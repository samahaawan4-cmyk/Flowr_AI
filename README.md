# Flowr + your trained JARVIS model

Flowr's desktop app connects to your own Qwen2.5-1.5B model with its trained PEFT adapter, hosted by the JARVIS API notebook on a Colab T4 GPU.

## Connect JARVIS
1. Open your `JARVIS_API_SERVER_FIXED.ipynb` notebook in Google Colab.
2. Select a T4 GPU and run the notebook cells from top to bottom.
3. Enter your private API key when the notebook asks for it. Use the same key in Flowr. Never paste the key into GitHub or a notebook code cell.
4. Start the Cloudflare Quick Tunnel cell and copy the printed `https://....trycloudflare.com` URL.
5. Open Flowr's **Connection / Model API Settings**.
6. Paste the tunnel URL (without `/chat`) and the same API key. Press **Test connection**, then **Save & launch**.

Keep the Colab runtime and Cloudflare tunnel running while you use Flowr. The free Quick Tunnel URL changes when the runtime/tunnel restarts; update Flowr's URL when that happens.

## API protocol
Flowr sends `POST /chat` with JSON `{"message":"..."}` and the `x-api-key` header. The notebook returns JSON `{"response":"..."}`. Flowr adapts that response to its existing streaming chat UI. Chat history remains stored by Flowr locally; recent turns are sent as context with each request.

## Development
- `npm install`
- `npm run dev`
- `npm run build`

The desktop package bundles the local Flowr bridge and UI. Your model inference remains on the Colab GPU, not on your PC.
