/**
 * A fee sponsor for Lifeboat accounts, over HTTP.
 *
 *   npm run sponsor                 # http://localhost:8787, friendbot-funded key
 *   SPONSOR_SECRET=S… PORT=8787 npm run sponsor
 *
 *   GET  /info    -> { address, factory, lifeboatWasm, served }
 *   POST /submit  { operation: base64 XDR of a signed InvokeHostFunction op } -> { hash, url }
 *
 * The sponsor only ever sees signed auth entries; it never holds a Lifeboat key.
 */
import { Keypair, xdr } from "@stellar/stellar-sdk";
import { createServer } from "node:http";

import { loadDeployments } from "./deployments.js";
import { ensureFactory } from "./gasless-demo.js";
import { fund } from "./network.js";
import { SponsorRefused, localSponsor } from "./sponsor.js";

async function main() {
  const key = process.env.SPONSOR_SECRET ? Keypair.fromSecret(process.env.SPONSOR_SECRET) : Keypair.random();
  await fund(key.publicKey());
  const factory = await ensureFactory(key);
  const lifeboatWasm = loadDeployments()!.wasm.lifeboat;
  const sponsor = localSponsor(key, { factory, lifeboatWasm });
  const port = Number(process.env.PORT ?? 8787);

  createServer(async (req, res) => {
    const reply = (status: number, body: unknown) => {
      res.writeHead(status, {
        "content-type": "application/json",
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "content-type",
      });
      res.end(JSON.stringify(body));
    };
    if (req.method === "OPTIONS") return reply(204, {});
    if (req.method === "GET" && req.url === "/info") {
      return reply(200, { address: sponsor.address, factory, lifeboatWasm, served: sponsor.served });
    }
    if (req.method === "POST" && req.url === "/submit") {
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 64_000) return reply(413, { error: "request too large" });
      }
      try {
        const { operation } = JSON.parse(raw) as { operation: string };
        const result = await sponsor.submit(xdr.Operation.fromXDR(operation, "base64"));
        console.log(`sponsored ${result.hash}`);
        return reply(200, { hash: result.hash, url: result.url, returnValue: result.returnValue?.toXDR("base64") });
      } catch (e) {
        const msg = (e as Error).message;
        console.log(`refused: ${msg.slice(0, 160)}`);
        return reply(e instanceof SponsorRefused ? 403 : 400, { error: msg });
      }
    }
    reply(404, { error: "not found" });
  }).listen(port, () => {
    console.log(`Lifeboat sponsor on http://localhost:${port}`);
    console.log(`  fee payer ${sponsor.address}`);
    console.log(`  factory   ${factory}`);
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
