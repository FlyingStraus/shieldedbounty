// Minimal lightwalletd gRPC client (official walletrpc protos from zcash/lightwalletd).
import grpc from "@grpc/grpc-js";
import protoLoader from "@grpc/proto-loader";
import { fileURLToPath } from "node:url";

const PROTO = fileURLToPath(new URL("./proto/service.proto", import.meta.url));
const def = protoLoader.loadSync(PROTO, { keepCase: true, longs: String, enums: String, defaults: true, oneofs: true,
  includeDirs: [fileURLToPath(new URL("./proto/", import.meta.url))] });
const pkg = grpc.loadPackageDefinition(def).cash.z.wallet.sdk.rpc;

export function connect(host = process.env.LWD || "testnet.zec.rocks:443") {
  const c = new pkg.CompactTxStreamer(host, grpc.credentials.createSsl());
  const unary = (m, req) => new Promise((ok, fail) => c[m](req, { deadline: Date.now() + 20000 }, (e, r) => (e ? fail(e) : ok(r))));
  const stream = (m, req) => new Promise((ok, fail) => {
    const out = []; const s = c[m](req, { deadline: Date.now() + 30000 });
    s.on("data", (d) => out.push(d)); s.on("end", () => ok(out)); s.on("error", fail);
  });
  return {
    raw: c,
    info: () => unary("GetLightdInfo", {}),
    tip: () => unary("GetLatestBlock", {}),
    tx: (txidHex) => unary("GetTransaction", { hash: Buffer.from(txidHex, "hex").reverse() }),
    send: (rawHex) => unary("SendTransaction", { data: Buffer.from(rawHex, "hex"), height: 0 }),
    utxos: (address) => unary("GetAddressUtxos", { addresses: [address], startHeight: 0, maxEntries: 0 }),
    balance: (address) => unary("GetTaddressBalance", { addresses: [address] }),
    addressTxs: (address, start, end) => stream("GetTaddressTransactions", { address, range: { start: { height: start }, end: { height: end } } }),
  };
}
