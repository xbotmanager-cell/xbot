# XBOT Integration API v1 (Roster)
Auth: `X-Api-Key: <XBOT_API_KEY>` same value XBOT + Roster Render.
- GET /api/v1/health
- GET /api/v1/sessions/:number/status
- POST /api/v1/messages {to,text,session_number (REQUIRED: logged-in supervisor's own paired number),idempotency_key?,metadata?} — no fallback to another supervisor's session
- POST /api/v1/messages/batch {messages:[max100]}
- POST /api/v1/webhooks {url,events:["message.receipt"]}
Receipt: {type:"message.receipt",provider_message_id,status:sent|delivered|read,to,session_id,at}
X-XBOT-Signature: sha256=HMAC_SHA256(XBOT_API_KEY,jsonBody). Pair: xbot.lupinverse.site/pair
