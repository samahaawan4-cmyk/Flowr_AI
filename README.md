# Flowr + your trained JARVIS model

Flowr connects to your Qwen2.5-1.5B model with its trained PEFT adapter, hosted by the JARVIS API notebook on a Colab T4 GPU. A small Cloudflare Worker gives Flowr a stable URL even though the free Quick Tunnel URL changes.

## One-time permanent gateway setup

1. In Cloudflare, create a Workers KV namespace (for example, `JARVIS_KV`).
2. Create a Worker and paste the code from [cloudflare/jarvis-gateway.js](cloudflare/jarvis-gateway.js).
3. In the Worker settings, add a KV namespace binding with variable name **JARVIS_KV** and select the namespace you created.
4. Add a Worker secret named **REGISTRATION_SECRET**. Generate a private value in PowerShell with `py -c "import secrets; print(secrets.token_urlsafe(32))"`. Keep it private; you will enter it in the Colab notebook.
5. Deploy the Worker and copy its permanent `https://<worker-name>.<account>.workers.dev` URL.

## Connect JARVIS

1. Open the updated `JARVIS_API_SERVER_PERMANENT_GATEWAY.ipynb` notebook attached separately in this conversation in Google Colab.
2. Select a T4 GPU and run the notebook cells from top to bottom.
3. Enter your JARVIS API key when prompted.
4. When asked, enter your permanent Worker URL and the Worker registration secret. The notebook registers its current Quick Tunnel URL automatically.
5. In Flowr's **Connection / Model API Settings**, paste the permanent Worker URL (not the trycloudflare URL) and your JARVIS API key.
6. Press **Test connection**, then **Save & launch**.

After each Colab restart, rerun the notebook. It automatically updates the Worker with the new tunnel URL; Flowr's saved URL does not need to change. The Colab runtime still must be online for model inference.

## API protocol

Flowr sends `POST /chat` with JSON `{"message":"..."}` and the `x-api-key` header. The Worker forwards it to the currently registered Colab API. The notebook API returns `{"response":"..."}`. Chat history remains stored locally by Flowr.

## Development

- `npm install`
- `npm run dev`
- `npm run build`

Model inference remains on the Colab GPU, not on your PC.
