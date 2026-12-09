#!/usr/bin/env python3
"""Escalation for claude-local (local mode only). One hook for UserPromptSubmit, PreToolUse, PostToolUse,
PostToolUseFailure and Stop, plus `escalate.py check [file]` to validate a handoff file.

- Prompt time: a keyword classifier (design intent + risk domain, or 3 risk domains, or a large task). On a match
  this hook writes .handoff/HANDOFF.md itself and blocks the prompt: a 4B model has nothing to add to a task it
  should not do. Start the prompt with `local:` (or set CLAUDE_LOCAL_ESCALATE=off) to keep it local.
- Run time: the same command failing 3 times, 5 failed tool calls in a row, one file edited 8 times, or 80 tool
  calls arms escalation. So does /handoff. Once armed, only the handoff may be written, and Stop validates the
  file: 2 blocks, then this hook writes a fallback handoff from what it recorded.
- Fails open: if this script crashes the session goes on. It is not a safety gate (guard-*.sh are).
"""
import json, os, re, subprocess, sys, time
from pathlib import Path

SAME_CMD, STREAK, EDITS, TOOLS, STOP_BLOCKS = 3, 5, 8, 80, 2
SECTIONS = ["Task", "Context", "Files", "Done", "Open"]

DESIGN = re.compile(r"\b(architect\w*|design(ing)? (the|a|an|our)\b|system design|data ?model|schema design|"
                    r"threat model\w*|security (audit|review)|strategy|roadmap|plan (the|a|an|our)\b|keep us out of|"
                    r"how (should|do|can) we (structure|build|keep|scale)|(whole|entire) (codebase|app|project|site)|"
                    r"from scratch|rewrite (the|our))", re.I)
RISK = {
    "payments": r"\b(payments?|billing|stripe|paypal|checkout flow|pci|invoic\w+|subscriptions?)\b",
    "auth": r"\b(oauth|sso|saml|authentication|authori[sz]ation|jwt|session management|password (storage|hashing))\b",
    "security": r"\b(security|vulnerab\w+|encryption|secrets? management|xss|csrf|sql injection)\b",
    "tenancy": r"\b(multi-?tenan\w*|tenant isolation|row[- ]level security)\b",
    "compliance": r"\b(gdpr|hipaa|soc ?2|compliance)\b",
    "data": r"\b(database migration|data migration|migrate (the|our) (database|data)|sharding|replication)\b",
    "scale": r"\b(scal(e|ing|ability)|high availability|distributed|microservices?|idempoten\w+)\b",
}
FILE_RE = re.compile(r"[\w./-]+\.(php|js|mjs|ts|tsx|jsx|py|css|scss|html|astro|vue|svelte|liquid|twig|cs|json)\b")
SECRET_RE = re.compile(r"(sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|xox[abprs]-[A-Za-z0-9-]{10,}|"
                       r"-----BEGIN [A-Z ]*PRIVATE KEY-----)")
LOCK_MSG = ("Escalation required ({}). Do not continue the task. Only the handoff is allowed now: use the handoff "
            "skill to write .handoff/HANDOFF.md (headings Task, Context, Files, Done, Open; Open = what is unsolved "
            "and the exact error), then reply: ESCALATE: run claude-cloud --handoff")


def classify(prompt):
    """Return the reasons a prompt is beyond the local model, or [] to keep it local."""
    p = prompt.strip()
    if not p or p.startswith("/") or p.lower().startswith("local:"):
        return []
    design = DESIGN.search(p)
    risks = [k for k, r in RISK.items() if re.search(r, p, re.I)]
    files = set(m.group(0) for m in FILE_RE.finditer(p))
    why = []
    if design and risks:
        why.append(f"design request (\"{design.group(0)}\") in a risk area: {', '.join(risks)}")
    elif len(risks) >= 3:
        why.append(f"spans {len(risks)} risk areas: {', '.join(risks)}")
    if len(files) > 5:
        why.append(f"names {len(files)} files")
    if len(p) > 2000:
        why.append(f"{len(p)}-character task")
    return why


def section_map(text):
    out, cur = {}, None
    for line in text.splitlines():
        m = re.match(r"^##\s+(\w+)", line)
        if m:
            cur = m.group(1)
            out.setdefault(cur, []).append([])
        elif cur:
            out[cur][-1].append(line)
    return {k: ["\n".join(b).strip() for b in v] for k, v in out.items()}


def validate(path, root):
    """Problems with a handoff file; [] means it is usable."""
    f = Path(path)
    if not f.is_file() or not f.read_text(errors="replace").strip():
        return [f"{f} is missing or empty"]
    text = f.read_text(errors="replace")
    probs = []
    if len(text) > 30000:
        probs.append("longer than 30,000 characters")
    secs = section_map(text)
    order = [m.group(1) for m in re.finditer(r"^##\s+(\w+)", text, re.M) if m.group(1) in SECTIONS]
    for s in SECTIONS:
        n = len(secs.get(s, []))
        if n != 1:
            probs.append(f"heading '## {s}' found {n} times (need exactly 1)")
        elif not secs[s][0]:
            probs.append(f"section {s} is empty")
    if not probs and order != SECTIONS:
        probs.append("headings out of order (need Task, Context, Files, Done, Open)")
    if len(secs.get("Task", [""])[0]) < 15:
        probs.append("Task is too short to continue from")
    op = re.sub(r"^[-*\s]+", "", secs.get("Open", [""])[0]).lower()
    if not op or re.match(r"(none|n/a|nothing)\b", op):
        probs.append("Open lists nothing: a handoff must say what is unsolved")
    for tok in re.findall(r"`([^`\s]+)`", secs.get("Files", [""])[0]):
        if ("/" in tok or "." in tok) and not tok.startswith(("http", "-")) and not (Path(root) / tok).exists():
            probs.append(f"Files lists `{tok}`, which does not exist")
    if SECRET_RE.search(text):
        probs.append("contains something that looks like a secret")
    return probs


def git(root, *args):
    try:
        return subprocess.run(["git", "-C", str(root), *args], capture_output=True, text=True, timeout=5).stdout.strip()
    except Exception:
        return ""


def repo_root(cwd):
    return Path(git(cwd, "rev-parse", "--show-toplevel") or cwd)


def exclude_handoff(root):
    ex = git(root, "rev-parse", "--git-path", "info/exclude")
    if ex:
        ex = (Path(root) / ex).resolve()
        if ".handoff/" not in (ex.read_text().splitlines() if ex.exists() else []):
            ex.parent.mkdir(parents=True, exist_ok=True)
            with ex.open("a") as fh:
                fh.write(".handoff/\n")


def context_lines(root):
    lines = [f"- Directory: `{root}`"]
    branch = git(root, "branch", "--show-current")
    if branch:
        dirty = [l for l in git(root, "status", "--porcelain").splitlines() if l.strip()]
        lines.append(f"- Git branch `{branch}`, {len(dirty)} uncommitted file(s)")
    pkg = root / "package.json"
    if pkg.is_file():
        try:
            j = json.loads(pkg.read_text())
            scripts = ", ".join(f"`npm run {k}`" for k in ("test", "lint", "build") if k in j.get("scripts", {}))
            lines.append(f"- Node project `{j.get('name', '?')}`" + (f"; checks: {scripts}" if scripts else ""))
        except Exception:
            lines.append("- Node project (package.json unreadable)")
    for marker, label in (("composer.json", "PHP/Composer project"), ("wp-content", "WordPress site"),
                          ("style.css", "theme root (style.css)"), ("astro.config.mjs", "Astro site")):
        if (root / marker).exists():
            lines.append(f"- {label}")
    return lines


def write_handoff(root, task, done, opened, files=()):
    d = root / ".handoff"
    d.mkdir(exist_ok=True)
    f = d / "HANDOFF.md"
    if f.exists():
        f.rename(d / f"HANDOFF.{int(f.stat().st_mtime)}.md")
    flist = [f"- `{p}` — changed" for p in files] or ["- none recorded"]
    f.write_text("\n".join(["# Handoff", "## Task", task.strip(), "## Context", *context_lines(root), "## Files",
                            *flist, "## Done", *done, "## Open", *opened, ""]))
    exclude_handoff(root)
    return f


def state_path(sid):
    base = Path(os.environ.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude-local") / "escalate"
    base.mkdir(parents=True, exist_ok=True)
    return base / f"{re.sub(r'[^A-Za-z0-9_-]', '_', sid or 'nosession')}.json"


def say(event, **out):
    print(json.dumps(out if out else {}))


def ctx(event, text):
    say(event, hookSpecificOutput={"hookEventName": event, "additionalContext": text})


def arm(st, reason):
    if not st.get("required"):
        st["required"] = reason
        return True
    return False


def main():
    if len(sys.argv) > 1 and sys.argv[1] == "check":
        f = Path(sys.argv[2] if len(sys.argv) > 2 else ".handoff/HANDOFF.md")
        root = repo_root(f.resolve().parent.parent if f.parent.name == ".handoff" else Path.cwd())
        probs = validate(f, root)
        print("ok" if not probs else "\n".join(f"- {p}" for p in probs))
        return 0 if not probs else 1

    e = json.load(sys.stdin)
    if os.environ.get("CLAUDE_LOCAL_ESCALATE", "").lower() == "off":
        return 0
    ev, cwd = e.get("hook_event_name"), Path(e.get("cwd") or os.getcwd())
    sp = state_path(e.get("session_id"))
    st = json.loads(sp.read_text()) if sp.exists() else {}
    root = repo_root(cwd)
    handoff = root / ".handoff" / "HANDOFF.md"

    checked = False  # a verdict for the current handoff file was computed in this call
    if ev == "UserPromptSubmit":
        prompt = e.get("prompt", "")
        if prompt.strip().startswith("/handoff"):
            arm(st, "you asked for /handoff")
        else:
            why = classify(prompt)
            st = {"task": prompt, "fails": {}, "streak": 0, "edits": {}, "tools": 0, "stop_blocks": 0}
            if why:
                f = write_handoff(root, prompt,
                                  ["- Nothing: the local complexity check escalated at the prompt. Checks: not run."],
                                  ["- The whole task. Escalated because: " + "; ".join(why) + "."])
                st["required"], st["auto_written"] = "; ".join(why), True
                st["problems"], checked = validate(f, root), True  # resolved stays Stop's to set: Stop re-validates
                say(ev, decision="block", reason=(
                    f"Escalated to Claude: {'; '.join(why)}.\nHandoff written to {f}.\nRun: claude-cloud --handoff\n"
                    "To keep this local, resend the prompt starting with 'local:'."))

    elif ev == "PreToolUse":
        name, inp = e.get("tool_name", ""), e.get("tool_input") or {}
        if name == "Skill" and str(inp.get("skill", "")).lstrip("/") == "handoff":
            arm(st, "the handoff skill was started")
        elif st.get("required"):
            path = str(inp.get("file_path", ""))
            cmd = str(inp.get("command", "")).strip()
            ok = (name in ("Read", "Grep", "Glob", "Skill")
                  or (name in ("Write", "Edit", "MultiEdit") and path.endswith(".handoff/HANDOFF.md"))
                  or (name == "Bash" and re.match(r"^(git (status|diff|log|rev-parse|branch)\b|ls\b|pwd\b)", cmd)))
            if not ok:
                say(ev, hookSpecificOutput={"hookEventName": ev, "permissionDecision": "deny",
                                            "permissionDecisionReason": LOCK_MSG.format(st["required"])})

    elif ev in ("PostToolUse", "PostToolUseFailure"):
        name, inp = e.get("tool_name", ""), e.get("tool_input") or {}
        st["tools"] = st.get("tools", 0) + 1
        fails, edits = st.setdefault("fails", {}), st.setdefault("edits", {})
        reason = None
        if ev == "PostToolUseFailure":
            st["streak"] = st.get("streak", 0) + 1
            if name == "Bash":
                cmd = " ".join(str(inp.get("command", "")).split())
                fails[cmd] = fails.get(cmd, 0) + 1
                st["last_error"] = f"`{cmd[:200]}` → {str(e.get('error', ''))[:400]}"
                if fails[cmd] >= SAME_CMD:
                    reason = f"`{cmd[:120]}` failed {fails[cmd]} times"
            if not reason and st["streak"] >= STREAK:
                reason = f"{st['streak']} tool calls failed in a row"
        else:
            st["streak"] = 0
            if name == "Bash":
                fails.pop(" ".join(str(inp.get("command", "")).split()), None)
            path = str(inp.get("file_path", ""))
            if name in ("Edit", "Write", "MultiEdit") and path and not path.endswith(".handoff/HANDOFF.md"):
                edits[path] = edits.get(path, 0) + 1
                if edits[path] >= EDITS:
                    reason = f"{Path(path).name} edited {edits[path]} times without finishing"
        if not reason and st["tools"] >= TOOLS:
            reason = f"{st['tools']} tool calls on one task"
        if reason and arm(st, reason):
            ctx(ev, LOCK_MSG.format(reason))

    elif ev == "Stop" and st.get("required") and not st.get("resolved"):
        probs = validate(handoff, root)
        st["problems"], checked = probs, True  # read by the session-dashboard mod, as is handoff_mtime below
        if not probs:
            st["resolved"] = "valid"
            exclude_handoff(root)
        elif st.get("stop_blocks", 0) < STOP_BLOCKS:
            st["stop_blocks"] = st.get("stop_blocks", 0) + 1
            say(ev, decision="block", reason=LOCK_MSG.format(st["required"]) + "\nThe handoff file is not usable yet:\n"
                + "\n".join(f"- {p}" for p in probs))
        else:
            if handoff.exists():
                handoff.rename(handoff.with_name("HANDOFF.invalid.md"))
            files = [p for p in st.get("edits", {}) if Path(p).exists()]
            rel = [os.path.relpath(p, root) for p in files]
            opened = [f"- Escalated because: {st['required']}."]
            if st.get("last_error"):
                opened.append(f"- Last failure: {st['last_error']}")
            if (root / ".handoff" / "HANDOFF.invalid.md").exists():
                opened.append("- The local model's own attempt is in `.handoff/HANDOFF.invalid.md` (failed validation).")
            write_handoff(root, st.get("task") or "unknown: the session started before this hook recorded the task",
                          ["- The local model did not write a valid handoff; this one was written by the escalate "
                           "hook from what it recorded. Checks: see Open."], opened, rel)
            st["resolved"] = "fallback"
            say(ev, systemMessage=f"Escalation: wrote a fallback handoff to {handoff}. Run: claude-cloud --handoff")

    if checked and handoff.exists():
        st["handoff"], st["handoff_mtime"] = str(handoff), handoff.stat().st_mtime
    st["updated"] = int(time.time())
    sp.write_text(json.dumps(st))
    return 0


if __name__ == "__main__":
    if sys.argv[1:2] == ["check"]:
        sys.exit(main())  # the validator must not fail open
    try:
        sys.exit(main())
    except Exception as exc:  # fail open: never break the session over escalation bookkeeping
        print(f"escalate.py: {exc}", file=sys.stderr)
        sys.exit(0)
