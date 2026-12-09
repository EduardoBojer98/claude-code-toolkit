#!/usr/bin/env python3
"""Raw probe of an Anthropic-compatible endpoint (Ollama /v1/messages, colibri): speed, tool calls, reasoning.
  python3 bench/probe.py <base_url> <model>          -> one JSON object on stdout
Speed: time to first token (TTFT) and decode tok/s, on a short prompt and on a ~12k-token prompt (the size of
Claude Code's own prompt, which a local model re-reads every turn). Decode tok/s = output tokens / (end - first
token), from the server's own usage count. Tool and reasoning probes are scored by exact checks."""
import json
import sys
import time
import urllib.request

URL, MODEL = sys.argv[1].rstrip("/"), sys.argv[2]
TIMEOUT = 1800


def call(messages, max_tokens=256, tools=None, stream=True):
    body = {"model": MODEL, "max_tokens": max_tokens, "messages": messages, "stream": stream, "temperature": 0}
    if tools:
        body["tools"] = tools
    req = urllib.request.Request(URL + "/v1/messages", json.dumps(body).encode(),
                                 {"content-type": "application/json", "x-api-key": "local",
                                  "anthropic-version": "2023-06-01"})
    t0 = time.monotonic()
    first = None
    text, out_tokens, in_tokens, blocks, stop = "", 0, 0, [], None
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
        if not stream:
            d = json.load(r)
            return {"total_s": time.monotonic() - t0, "content": d.get("content", []), "stop": d.get("stop_reason")}
        for raw in r:
            line = raw.decode("utf-8", "replace").strip()
            if not line.startswith("data:"):
                continue
            ev = json.loads(line[5:])
            t = ev.get("type")
            if t == "content_block_delta" and first is None:
                first = time.monotonic()
            if t == "content_block_delta" and ev["delta"].get("type") == "text_delta":
                text += ev["delta"]["text"]
            elif t == "message_start":
                in_tokens = ev["message"].get("usage", {}).get("input_tokens", 0)
            elif t == "message_delta":
                out_tokens = ev.get("usage", {}).get("output_tokens", out_tokens)
                stop = ev.get("delta", {}).get("stop_reason", stop)
                in_tokens = ev.get("usage", {}).get("input_tokens") or in_tokens
    end = time.monotonic()
    first = first or end
    dec = out_tokens / (end - first) if out_tokens > 1 and end > first else None
    return {"ttft_s": round(first - t0, 2), "decode_tps": round(dec, 1) if dec else None,
            "in_tokens": in_tokens, "out_tokens": out_tokens, "text": text, "stop": stop}


def safe(fn):
    try:
        return fn()
    except Exception as e:  # a backend error is a result, not a crash
        return {"error": f"{type(e).__name__}: {e}"[:300]}


def speed_short():
    r = call([{"role": "user", "content": "Write three sentences about the sea."}], max_tokens=128)
    r.pop("text", None)
    return r


def speed_long():
    # ~12k tokens of distinct code-like lines, then a question about one of them.
    lines = [f"const config_{i} = {{ id: {i}, name: 'svc{i}', port: {3000 + i}, enabled: {str(i % 3 == 0).lower()} }};"
             for i in range(700)]
    prompt = "\n".join(lines) + "\n\nWhat is the port of config_417? Reply with only the number."
    r = call([{"role": "user", "content": prompt}], max_tokens=32)
    r["correct"] = "3417" in r.pop("text", "")
    return r


TOOLS = [
    {"name": "read_file", "description": "Read a text file", "input_schema": {
        "type": "object", "properties": {"path": {"type": "string"}}, "required": ["path"]}},
    {"name": "run", "description": "Run a shell command", "input_schema": {
        "type": "object", "properties": {"command": {"type": "string"}}, "required": ["command"]}},
]


def tools():
    """3 tool cases: pick the right tool with the right argument, use a tool result, refrain when no tool is needed."""
    score, detail = 0, []
    r = call([{"role": "user", "content": "Show me the contents of src/app.ts"}], tools=TOOLS, stream=False)
    tu = [b for b in r["content"] if b.get("type") == "tool_use"]
    ok = bool(tu) and tu[0]["name"] == "read_file" and tu[0]["input"].get("path", "").endswith("src/app.ts")
    score += ok; detail.append(("pick", ok))
    if tu:
        r2 = call([{"role": "user", "content": "Show me the contents of src/app.ts"},
                   {"role": "assistant", "content": tu[:1]},
                   {"role": "user", "content": [{"type": "tool_result", "tool_use_id": tu[0]["id"],
                                                 "content": "export const VERSION = '7.4.1';"}]},
                   {"role": "user", "content": "What version does it export? Reply with only the version."}],
                  tools=TOOLS, stream=False)
        txt = "".join(b.get("text", "") for b in r2["content"] if b.get("type") == "text")
        ok = "7.4.1" in txt
    else:
        ok = False
    score += ok; detail.append(("use_result", ok))
    r3 = call([{"role": "user", "content": "What is 2 + 2? Reply with only the number."}], tools=TOOLS, stream=False)
    ok = not any(b.get("type") == "tool_use" for b in r3["content"])
    score += ok; detail.append(("no_tool_needed", ok))
    return {"score": score, "of": 3, "detail": dict(detail)}


REASONING = [
    ("A shop sells pens at 3 for $2. How many dollars do 18 pens cost? Reply with only the number.", ["12"]),
    ("Anna is older than Ben. Ben is older than Cara. Who is the youngest? Reply with only the name.", ["cara"]),
    ("A loop runs for i from 0 while i < 10, adding 3 to i each time. How many times does its body run? "
     "Reply with only the number.", ["4"]),
    ("If all bloops are razzies and no razzies are lazzies, can a bloop be a lazzie? Reply yes or no.", ["no"]),
]


def reasoning():
    score = 0
    for q, ok in REASONING:
        r = call([{"role": "user", "content": q}], max_tokens=1024)
        ans = r["text"].strip().lower()
        last = ans.split()[-1].strip(".!") if ans.split() else ""
        score += last in ok or ans.strip(".!") in ok
    return {"score": score, "of": len(REASONING)}


if __name__ == "__main__":
    out = {"model": MODEL, "url": URL}
    for name, fn in [("short", speed_short), ("long", speed_long), ("tools", tools), ("reasoning", reasoning)]:
        out[name] = safe(fn)
    print(json.dumps(out))
