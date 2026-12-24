import test from "node:test";
import assert from "node:assert/strict";
import handler from "../../api/ask-escalate.js";

async function scenario({budget = 1, failOwner = false, failCopy = false} = {}) {
  const env = { NODE_ENV:"production", KV_REST_API_URL:"https://fixture.invalid/redis", KV_REST_API_TOKEN:"fixture", RESEND_API_KEY:"fixture", ASK_FROM_EMAIL:"sender@example.invalid", ASK_TO_EMAIL:"owner@example.invalid" };
  const old = Object.fromEntries(Object.keys(env).map(k=>[k, process.env[k]]));
  const originalFetch=globalThis.fetch;
  const originalError=console.error;
  const calls=[];
  const response={code:200,headers:{},setHeader(k,v){this.headers[k]=v;},status(c){this.code=c;return this;},json(b){this.body=b;return this;}};
  try {
    Object.assign(process.env,env);
    console.error=()=>{};
    globalThis.fetch=async (url,opts)=>{
      const body=JSON.parse(opts.body);
      calls.push({url,body});
      if(url===env.KV_REST_API_URL) return new Response(JSON.stringify({result:[body[3].endsWith(':global:owner')?budget:1,1000]}));
      assert.equal(url,"https://api.resend.com/emails");
      const owner=body.to[0]===env.ASK_TO_EMAIL;
      if((owner&&failOwner)||(!owner&&failCopy)) throw Error("synthetic transport failure");
      return new Response(JSON.stringify({id:"fixture-receipt"}));
    };
    await handler({method:"POST",headers:{host:"fixture.invalid",origin:"https://fixture.invalid","x-forwarded-for":"192.0.2.1"},body:{question:"What is the Floor?",email:"reader@example.invalid",sendCopy:true}},response);
  } finally {
    globalThis.fetch=originalFetch; console.error=originalError;
    for(const k of Object.keys(env)) old[k]===undefined?delete process.env[k]:process.env[k]=old[k];
  }
  return {response,calls};
}
test("global escalation ceiling prevents any email after exhaustion",async()=>{
  const {response,calls}=await scenario({budget:21});
  assert.equal(response.code,503);
  assert.equal(calls.length,2);
  assert.match(calls[1].body[3],/:global:owner$/);
  assert.equal(calls[1].body[4],"86400000");
});
test("accepted owner delivery is not marked failed if optional copy transport fails",async()=>{
  const {response,calls}=await scenario({failCopy:true});
  assert.equal(response.code,200); assert.equal(response.body.ok,true);
  assert.match(response.body.warning,/copy could not be delivered/);
  assert.equal(calls.filter(c=>c.url.includes("resend.com")).length,2);
});
test("ambiguous owner transport failure does not initiate a copy",async()=>{
  const {response,calls}=await scenario({failOwner:true});
  assert.equal(response.code,502); assert.match(response.body.error,/could not be confirmed/);
  assert.equal(calls.filter(c=>c.url.includes("resend.com")).length,1);
});

test("Ask's common parser enforces object bytes, structure and HTTPS origins", async () => {
  const {readJsonBody, validSameSiteOrigin}=await import("../../api/ask/lib.mjs");
  for(const body of [null,[], "null","[]","1"]) await assert.rejects(readJsonBody({body}), /invalid-json/);
  await assert.rejects(readJsonBody({body:{question:"x".repeat(18001)}}),/request-too-large/);
  await assert.rejects(readJsonBody({body:"x".repeat(18001)}),/request-too-large/);
  assert.deepEqual(await readJsonBody({body:'{"question":"What is the Floor?"}'}),{question:"What is the Floor?"});
  assert.equal(validSameSiteOrigin({headers:{host:"fixture.invalid",origin:"http://fixture.invalid"}}),false);
  assert.equal(validSameSiteOrigin({headers:{host:"fixture.invalid",origin:"https://fixture.invalid"}}),true);
  assert.equal(validSameSiteOrigin({headers:{host:"fixture.invalid"}}),false);
});
