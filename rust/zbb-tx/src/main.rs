//! zbb-tx: the bounty hub's transaction tool (Zcash testnet, transparent only).
//!
//!   zbb-tx keygen                 -> {"sk": hex, "address": "tm..."}
//!   zbb-tx build  < request.json  -> {"txid", "raw", "fee"}
//!   zbb-tx parse  <raw hex>       -> {"txid", "vin": [...], "vout": [...]}
//!
//! Built on librustzcash (zcash_primitives' Builder::add_transparent_null_data_output).

use std::io::Read;

use rand::Rng as _;
use serde::{Deserialize, Serialize};
use serde_json::json;
use zcash_primitives::transaction::{
    builder::{BuildConfig, Builder},
    fees::zip317,
    Transaction,
};
use zcash_protocol::{
    consensus::{BlockHeight, BranchId, TEST_NETWORK},
    value::Zatoshis,
};
use zcash_transparent::{
    address::{Script, TransparentAddress},
    builder::{NoPqKeys, TransparentSigningSet},
    bundle::{OutPoint, TxOut},
};

const TESTNET_P2PKH: [u8; 2] = [0x1d, 0x25];
const TESTNET_P2SH: [u8; 2] = [0x1c, 0xba];

type Res<T> = Result<T, String>;

fn encode_addr(a: &TransparentAddress) -> String {
    let (prefix, hash) = match a {
        TransparentAddress::PublicKeyHash(h) => (TESTNET_P2PKH, h),
        TransparentAddress::ScriptHash(h) => (TESTNET_P2SH, h),
        #[allow(unreachable_patterns)]
        _ => return String::new(),
    };
    let mut v = prefix.to_vec();
    v.extend_from_slice(hash);
    bs58::encode(v).with_check().into_string()
}

fn decode_addr(s: &str) -> Res<TransparentAddress> {
    let v = bs58::decode(s).with_check(None).into_vec().map_err(|e| format!("bad address {s}: {e}"))?;
    if v.len() != 22 {
        return Err(format!("bad address length: {s}"));
    }
    let mut h = [0u8; 20];
    h.copy_from_slice(&v[2..]);
    match [v[0], v[1]] {
        TESTNET_P2PKH => Ok(TransparentAddress::PublicKeyHash(h)),
        TESTNET_P2SH => Ok(TransparentAddress::ScriptHash(h)),
        _ => Err(format!("not a testnet transparent address: {s}")),
    }
}

fn zats(v: u64) -> Res<Zatoshis> {
    Zatoshis::from_u64(v).map_err(|_| format!("bad amount {v}"))
}

#[derive(Deserialize)]
struct Input {
    txid: String, // display order (as explorers show it)
    vout: u32,
    value: u64,
    script: String, // hex scriptPubKey
}

#[derive(Deserialize)]
struct Output {
    address: String,
    value: u64,
}

#[derive(Deserialize)]
struct BuildReq {
    height: u32,      // current chain tip; the tx targets height + 1
    sk: String,       // hex secret key that owns every input
    inputs: Vec<Input>,
    outputs: Vec<Output>,
    op_return: String, // hex, up to 80 bytes
    change: String,    // change address
}

fn outpoint(txid_display: &str, n: u32) -> Res<OutPoint> {
    let mut h: [u8; 32] = hex::decode(txid_display)
        .map_err(|e| e.to_string())?
        .try_into()
        .map_err(|_| "txid must be 32 bytes".to_string())?;
    h.reverse(); // display order -> internal order
    Ok(OutPoint::new(h, n))
}

fn builder_for(req: &BuildReq, change_value: Option<u64>, pk: secp256k1::PublicKey) -> Res<Builder<zcash_protocol::consensus::TestNetwork, ()>> {
    let target = BlockHeight::from_u32(req.height + 1);
    let mut b = Builder::new(
        TEST_NETWORK,
        target,
        BuildConfig::Standard {
            sapling_anchor: None,
            orchard_anchor: None,
            ironwood_anchor: None,
            orchard_padding: zcash_primitives::transaction::builder::BundlePadding { bundle_required: false, pad_to_minimum: None },
            ironwood_padding: zcash_primitives::transaction::builder::BundlePadding { bundle_required: false, pad_to_minimum: None },
        },
    );
    for i in &req.inputs {
        let script = Script(zcash_script::script::Code(hex::decode(&i.script).map_err(|e| e.to_string())?));
        b.add_transparent_p2pkh_input(pk, outpoint(&i.txid, i.vout)?, TxOut::new(zats(i.value)?, script))
            .map_err(|e| format!("input: {e:?}"))?;
    }
    for o in &req.outputs {
        b.add_transparent_output(&decode_addr(&o.address)?, zats(o.value)?)
            .map_err(|e| format!("output: {e:?}"))?;
    }
    if !req.op_return.is_empty() {
        let data = hex::decode(&req.op_return).map_err(|e| e.to_string())?;
        b.add_transparent_null_data_output::<zip317::FeeError>(&data)
            .map_err(|e| format!("op_return: {e:?}"))?;
    }
    if let Some(v) = change_value {
        b.add_transparent_output(&decode_addr(&req.change)?, zats(v)?)
            .map_err(|e| format!("change: {e:?}"))?;
    }
    Ok(b)
}

fn build(req: BuildReq) -> Res<serde_json::Value> {
    let skb: [u8; 32] = hex::decode(&req.sk).map_err(|e| e.to_string())?.try_into().map_err(|_| "sk must be 32 bytes".to_string())?;
    let sk = secp256k1::SecretKey::from_secret_bytes(skb).map_err(|e| e.to_string())?;
    let mut signing = TransparentSigningSet::new();
    let pk = signing.add_key(sk);

    #[allow(deprecated)]
    let rule = zip317::FeeRule::standard();
    let total_in: u64 = req.inputs.iter().map(|i| i.value).sum();
    let total_out: u64 = req.outputs.iter().map(|o| o.value).sum();

    // Fee with a change output present (1 zat placeholder), then decide if change is worth keeping.
    let fee_with_change = u64::from(
        builder_for(&req, Some(1), pk)?.get_fee(&rule).map_err(|e| format!("fee: {e:?}"))?,
    );
    let change = total_in
        .checked_sub(total_out + fee_with_change)
        .ok_or_else(|| format!("not enough funds: have {total_in}, need {} + fee {fee_with_change}", total_out))?;
    const DUST: u64 = 5_000;
    let (b, fee) = if change >= DUST {
        (builder_for(&req, Some(change), pk)?, fee_with_change)
    } else {
        let f = u64::from(builder_for(&req, None, pk)?.get_fee(&rule).map_err(|e| format!("fee: {e:?}"))?);
        if total_in < total_out + f {
            return Err("not enough funds for the fee".into());
        }
        // Leftover below dust goes to the fee rule's change; rebuild without change.
        (builder_for(&req, None, pk)?, total_in - total_out)
    };

    let mut rng = rand::rng();
    let res = b
        .build(
            &signing,
            &NoPqKeys,
            &[],
            &[],
            &mut rng,
            &sapling::prover::mock::MockSpendProver,
            &sapling::prover::mock::MockOutputProver,
            &rule,
        )
        .map_err(|e| format!("build: {e:?}"))?;
    let tx = res.transaction();
    let mut raw = Vec::new();
    tx.write(&mut raw).map_err(|e| e.to_string())?;
    Ok(json!({ "txid": tx.txid().to_string(), "raw": hex::encode(raw), "fee": fee }))
}

#[derive(Serialize)]
struct VinOut {
    txid: String,
    vout: u32,
}

fn parse(raw_hex: &str) -> Res<serde_json::Value> {
    let raw = hex::decode(raw_hex.trim()).map_err(|e| e.to_string())?;
    let tx = Transaction::read(&raw[..], BranchId::Nu8).map_err(|e| format!("parse: {e}"))?;
    let mut vin = vec![];
    let mut vout = vec![];
    if let Some(t) = tx.transparent_bundle() {
        for i in t.vin() {
            let mut h = *i.prevout().hash();
            h.reverse();
            vin.push(VinOut { txid: hex::encode(h), vout: i.prevout().n() });
        }
        for o in t.vout() {
            let script = &o.script_pubkey().0 .0;
            let addr = o.recipient_address().map(|a| encode_addr(&a));
            // OP_RETURN (0x6a) + one push: return the pushed bytes
            let op_return = if script.first() == Some(&0x6a) && script.len() >= 2 {
                let (start, len) = match script[1] {
                    n @ 1..=75 => (2usize, n as usize),
                    0x4c if script.len() >= 3 => (3, script[2] as usize),
                    _ => (2, 0),
                };
                script.get(start..start + len).map(hex::encode)
            } else {
                None
            };
            vout.push(json!({ "value": u64::from(o.value()), "address": addr, "op_return": op_return }));
        }
    }
    Ok(json!({ "txid": tx.txid().to_string(), "vin": vin, "vout": vout }))
}

fn keygen() -> Res<serde_json::Value> {
    let mut buf = [0u8; 32];
    loop {
        rand::rng().fill_bytes(&mut buf);
        if let Ok(sk) = secp256k1::SecretKey::from_secret_bytes(buf) {
            let pk = secp256k1::PublicKey::from_secret_key(&sk);
            let addr = TransparentAddress::from_pubkey(&pk);
            return Ok(json!({ "sk": hex::encode(sk.secret_bytes()), "address": encode_addr(&addr) }));
        }
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let out = match args.get(1).map(String::as_str) {
        Some("keygen") => keygen(),
        Some("mnemonic") => { let mut e = [0u8; 32]; rand::rng().fill_bytes(&mut e); bip39::Mnemonic::from_entropy(&e).map(|m| json!({ "mnemonic": m.to_string() })).map_err(|e| e.to_string()) }
        Some("build") => {
            let mut s = String::new();
            std::io::stdin().read_to_string(&mut s).ok();
            serde_json::from_str::<BuildReq>(&s).map_err(|e| format!("request: {e}")).and_then(build)
        }
        Some("parse") => match args.get(2) {
            Some(h) => parse(h),
            None => Err("usage: zbb-tx parse <raw hex>".into()),
        },
        _ => Err("usage: zbb-tx keygen | build < req.json | parse <hex>".into()),
    };
    match out {
        Ok(v) => println!("{v}"),
        Err(e) => {
            println!("{}", json!({ "error": e }));
            std::process::exit(1);
        }
    }
}
