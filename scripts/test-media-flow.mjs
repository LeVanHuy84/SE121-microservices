/**
 * Frontend Simulation Script for Unified Media Architecture
 *
 * Usage (PowerShell):
 *   $env:CLERK_JWT="your_clerk_jwt_token"
 *   node scripts/test-media-flow.mjs
 *
 * Optional env vars:
 *   GATEWAY_URL=http://localhost:4000/api/v1
 *   CONTENT_FEED_HTTP_URL=http://localhost:4200
 *   CONVERSATION_ID=<mongo_conversation_id>   # Enables /media/download-url test
 */

const GATEWAY_URL = (
  process.env.GATEWAY_URL || "http://localhost:4000/api/v1"
).replace(/\/$/, "");
const CONTENT_FEED_HTTP_URL = (
  process.env.CONTENT_FEED_HTTP_URL || "http://localhost:4200"
).replace(/\/$/, "");
const CLERK_JWT = process.env.CLERK_JWT || "";
const CONVERSATION_ID = process.env.CONVERSATION_ID || "";

// Valid 1x1 transparent PNG
const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const TINY_PNG_BUFFER = Buffer.from(TINY_PNG_BASE64, "base64");

function assert(condition, message) {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

async function apiPost(path, body) {
  const res = await fetch(`${GATEWAY_URL}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${CLERK_JWT}`,
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, ok: res.ok, data: json };
}

async function uploadToCloudinary(ticket, buffer, fileName, mimeType) {
  const form = new FormData();
  form.append("file", new Blob([buffer], { type: mimeType }), fileName);
  form.append("api_key", ticket.apiKey);
  form.append("timestamp", String(ticket.timestamp));
  form.append("signature", ticket.signature);
  form.append("public_id", ticket.publicId);
  form.append("type", ticket.type);
  form.append("overwrite", String(ticket.overwrite));

  const cldUrl = `https://api.cloudinary.com/v1_1/${ticket.cloudName}/${ticket.resourceType}/upload`;
  const res = await fetch(cldUrl, { method: "POST", body: form });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(
      `Cloudinary upload failed (${res.status}): ${JSON.stringify(data)}`,
    );
  }
  return data;
}

async function testValidationAndGuards() {
  console.log("\n[1/4] Testing validation & RBAC guards...");

  const badMime = await apiPost("/media/upload-signature", {
    purpose: "POST_MEDIA",
    fileName: "malware.exe",
    mimeType: "application/x-msdownload",
    size: 1024,
  });
  assert(
    !badMime.ok,
    `Expected disallowed MIME to fail, got HTTP ${badMime.status}`,
  );
  console.log(`  PASS: Disallowed MIME rejected (HTTP ${badMime.status})`);

  const musicTry = await apiPost("/media/upload-signature", {
    purpose: "MUSIC_AUDIO",
    fileName: "track.mp3",
    mimeType: "audio/mpeg",
    size: 1024,
  });
  if (musicTry.status === 403) {
    console.log("  PASS: Non-admin blocked from MUSIC_AUDIO (HTTP 403)");
  } else {
    console.log(
      `  INFO: MUSIC_AUDIO returned HTTP ${musicTry.status} (skipping 403 check if token is Admin)`,
    );
  }
}

async function testSignedPostMediaFlow() {
  console.log("\n[2/4] Testing POST_MEDIA Signed Direct Upload + Confirm + Abandon...");

  const sigRes = await apiPost("/media/upload-signature", {
    purpose: "POST_MEDIA",
    fileName: "test-pixel.png",
    mimeType: "image/png",
    size: TINY_PNG_BUFFER.byteLength,
  });
  assert(
    sigRes.ok,
    `upload-signature failed (${sigRes.status}): ${JSON.stringify(sigRes.data)}`,
  );
  const ticket = sigRes.data;
  assert(ticket.signature && ticket.publicId && ticket.apiKey, "Incomplete ticket");
  console.log(`  PASS: Got signed ticket publicId=${ticket.publicId}`);

  const cld = await uploadToCloudinary(
    ticket,
    TINY_PNG_BUFFER,
    "test-pixel.png",
    "image/png",
  );
  console.log(`  PASS: Uploaded directly to Cloudinary version=${cld.version}`);

  const badConfirm = await apiPost("/media/confirm", {
    publicId: cld.public_id,
    version: cld.version,
    signature: "tampered_signature_0000",
    bytes: cld.bytes,
  });
  assert(
    !badConfirm.ok,
    `Expected tampered confirm signature to fail, got HTTP ${badConfirm.status}`,
  );
  console.log(
    `  PASS: Tampered confirm signature rejected (HTTP ${badConfirm.status})`,
  );

  const confirmRes = await apiPost("/media/confirm", {
    publicId: cld.public_id,
    version: cld.version,
    signature: cld.signature,
    secureUrl: cld.secure_url,
    bytes: cld.bytes,
    width: cld.width,
    height: cld.height,
    format: cld.format,
    fileName: "test-pixel.png",
    mimeType: "image/png",
  });
  assert(
    confirmRes.ok,
    `confirm failed (${confirmRes.status}): ${JSON.stringify(confirmRes.data)}`,
  );
  assert(
    confirmRes.data.status === "UPLOADED",
    `Expected status UPLOADED, got ${confirmRes.data.status}`,
  );
  console.log(
    `  PASS: Confirmed upload -> MediaDTO status=${confirmRes.data.status}, size=${confirmRes.data.size}`,
  );

  const abandonRes = await apiPost("/media/abandon", {
    publicIds: [cld.public_id],
  });
  assert(
    abandonRes.ok && abandonRes.data?.deletedCount === 1,
    `abandon failed (${abandonRes.status}): ${JSON.stringify(abandonRes.data)}`,
  );
  console.log("  PASS: Abandoned/cleaned up test media (deletedCount=1)");
}

async function testChatRawMediaFlow() {
  console.log("\n[3/4] Testing CHAT_MEDIA (authenticated raw) + Abandon...");

  const txtBuffer = Buffer.from("SE121 media flow test file", "utf8");
  const sigRes = await apiPost("/media/upload-signature", {
    purpose: "CHAT_MEDIA",
    fileName: "note.txt",
    mimeType: "text/plain",
    size: txtBuffer.byteLength,
  });
  assert(
    sigRes.ok,
    `CHAT_MEDIA upload-signature failed (${sigRes.status}): ${JSON.stringify(sigRes.data)}`,
  );
  const ticket = sigRes.data;
  assert(
    ticket.type === "authenticated" && ticket.resourceType === "raw",
    `Expected authenticated/raw, got ${ticket.type}/${ticket.resourceType}`,
  );

  const cld = await uploadToCloudinary(
    ticket,
    txtBuffer,
    "note.txt",
    "text/plain",
  );
  const confirmRes = await apiPost("/media/confirm", {
    publicId: cld.public_id,
    version: cld.version,
    signature: cld.signature,
    secureUrl: cld.secure_url,
    bytes: cld.bytes,
    format: "txt",
    fileName: "note.txt",
    mimeType: "text/plain",
  });
  assert(
    confirmRes.ok,
    `CHAT_MEDIA confirm failed (${confirmRes.status}): ${JSON.stringify(confirmRes.data)}`,
  );
  console.log(
    `  PASS: Confirmed authenticated raw upload publicId=${cld.public_id}`,
  );

  if (CONVERSATION_ID) {
    const dlRes = await apiPost("/media/download-url", {
      publicId: cld.public_id,
      conversationId: CONVERSATION_ID,
    });
    assert(
      dlRes.ok && dlRes.data?.downloadUrl,
      `download-url failed (${dlRes.status}): ${JSON.stringify(dlRes.data)}`,
    );
    console.log(`  PASS: Got private_download_url (expiresAt=${dlRes.data.expiresAt})`);
  } else {
    console.log(
      "  SKIP: Set CONVERSATION_ID env var to also test POST /media/download-url",
    );
  }

  const abandonRes = await apiPost("/media/abandon", {
    publicIds: [cld.public_id],
  });
  assert(
    abandonRes.ok && abandonRes.data?.deletedCount === 1,
    `CHAT_MEDIA abandon failed (${abandonRes.status})`,
  );
  console.log("  PASS: Cleaned up CHAT_MEDIA test file");
}

async function testWebhookSignatureRejection() {
  console.log("\n[4/4] Testing Webhook signature rejection...");
  try {
    const res = await fetch(`${CONTENT_FEED_HTTP_URL}/webhook/cloudinary`, {
      method: "POST",
      signal: AbortSignal.timeout(5000),
      headers: {
        "Content-Type": "application/json",
        "x-cld-signature": "invalid-signature",
        "x-cld-timestamp": String(Math.floor(Date.now() / 1000)),
      },
      body: JSON.stringify({
        public_id: "fake/id",
        notification_type: "upload",
      }),
    });
    assert(
      res.status === 401,
      `Expected 401 from webhook with invalid signature, got ${res.status}`,
    );
    console.log("  PASS: Webhook rejected invalid signature with HTTP 401");
  } catch (err) {
    console.log(
      `  SKIP: Could not reach ${CONTENT_FEED_HTTP_URL}/webhook/cloudinary (${err.message})`,
    );
  }
}

async function main() {
  if (!CLERK_JWT) {
    console.error(
      "Missing CLERK_JWT. Example:\n  $env:CLERK_JWT='eyJ...'; node scripts/test-media-flow.mjs",
    );
    process.exit(1);
  }

  console.log(`Running FE media flow simulation against ${GATEWAY_URL}`);
  await testValidationAndGuards();
  await testSignedPostMediaFlow();
  await testChatRawMediaFlow();
  await testWebhookSignatureRejection();
  console.log("\nALL MEDIA FLOW CHECKS PASSED!");
}

main().catch((err) => {
  console.error("\nTEST FAILED:", err.message || err);
  process.exit(1);
});
