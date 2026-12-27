#!/usr/bin/env python3
"""UserPromptSubmit hook: match the prompt and the project type to a task category and name the skill to load first.

The project type (WordPress, Shopify, custom site) comes from its files, so "make the header bigger" is enough. A skill
whose plugin is off is read straight from the plugin's folder on disk: nothing to enable, no new session.

Why: skill descriptions alone auto-fire unreliably; a generic "check your skills" reminder is ignored. Naming the
exact skill for the matched category works far better. Prints nothing when no category matches (0 tokens).
Edit ROUTES to add a category. Self-test:  python3 skill-router.py --test
Fails open: any error -> no output, prompt goes on.
"""
import json
import os
import re
import sys
from pathlib import Path

# (category, prompt regex, skills to call in order, plugin that provides them or None)
ROUTES = [
    # First: a long QA brief also mentions SEO, animation and bugs, and only MAX routes are named.
    ("Website QA", r"\b(website[- ]qa|qa (audit|pass|test(ing)?|report)|(full|complete|website|site) qa|quality assurance|"
     r"qa (the|this|my|our) .{0,30}(site|website|store|shop)|(production|release|launch)[- ]readiness|"
     r"test (the |this |my |our )?(whole|entire|full|complete) (web ?site|site|store)|cross-?browser test\w*)\b",
     ["website-qa"], None),
    ("SEO / AEO / GEO", r"\b(seo|aeo|geo\b|answer engine|generative engine|ai overviews?|llms\.txt|schema(\.org)? markup|"
     r"json-?ld|structured data|meta (title|description)s?|sitemap|robots\.txt|search console|rank(ing)?s?\b|keywords? research|"
     r"backlinks?|hreflang|serp)", ["claude-seo:seo", "claude-seo:seo-geo"], "claude-seo@agricidaniel-claude-seo"),
    ("WordPress", r"\b(wordpress(?!\s*(,|·|(and|or|/) shopify|agenc|developer))|wp[- ](cli|admin|content|config|theme|plugin|site|block|starter)s?|elementor|acf|scf|woocommerce|gutenberg|block theme|codemate starter)\b",
     ["web-dev-standards", "wordpress-official-agent-skills:wordpress-router"],
     "wordpress-official-agent-skills@wordpress-official-agent-skills"),
    ("Shopify", r"(?<!, )(?<!and )(?<!or )\bshopify\b(?!\s*(,|·|(and|or|/) \w+|agenc|developer))|\b(liquid (theme|template|section|snippet|file|code)s?|metafields?|metaobjects?|theme check)\b", ["web-dev-standards", "shopify-plugin:shopify"],
     "shopify-ai-toolkit@claude-plugins-official"),
    ("Cloudflare", r"\b(cloudflare|wrangler|workers?\.dev|durable objects?|turnstile)\b", ["cloudflare:cloudflare"],
     "cloudflare@claude-plugins-official"),
    ("GSAP animation", r"\b(gsap|scrolltrigger)\b", ["gsap-skills:gsap-core"], "gsap-skills@gsap-skills"),
    ("Animation / motion", r"\b(animat\w+|motion|transitions?|micro-?interactions?|easing|parallax)\b",
     ["improve-animations"], None),
    ("New design / page", r"\b((build|design|create|make)\b.{0,30}\b(landing page|website|homepage|home page|site|page|hero|portfolio)|"
     r"redesign|looks? (generic|ai|templated|bad|cheap))", ["web-dev-standards", "hallmark"], None),
    ("Design critique / polish", r"\b(polish|critique|audit the (ui|design)|ui review|design review|design system|design\.md)\b",
     ["impeccable"], None),
    ("Performance / Core Web Vitals", r"\b(core web vitals|cwv|lcp|inp|cls|lighthouse|page ?speed|slow (page|site|load))\b",
     ["modern-web-guidance:modern-web-guidance", "web-dev-standards"], None),
    ("Accessibility", r"\b(accessib\w+|a11y|wcag|screen ?readers?|aria|contrast ratio|keyboard nav\w*)\b",
     ["web-dev-standards", "modern-web-guidance:modern-web-guidance"], None),
    ("Bug / failure", r"\b(bugs? (in|on|with|when|where)|(fix|this|the|a|another|found a) bug\b|"
     r"(is|are|was|it'?s|its|still|got|looks?|behaves) (\w+ )?broken|broken (again|now|on|in|after)|(?<!what )(is|are|still) not working|"
     r"(doesn'?t|didn'?t|stopped) work(ing)?|(it|app|page|site|build|tests?|deploy|install|ci|form) (is |are |keeps? |still )?(fail(s|ed|ing)?|crash(es|ed|ing)?)|"
     r"(this|gets?|getting|got|gives?|throws?|shows?|fatal|returned) (me )?(an? |this )?error|error: |uncaught|stack ?trace|"
     r"(http|error|status) 500|500 (error|internal))",
     ["debug"], None),
    ("Security / deploy", r"\b(security (scan|review|audit)|vulnerab\w+|before (deploy|release|launch)|go live|pentest)\b",
     ["web-dev-standards"], None),
    ("Copy / outreach writing", r"\b(cold e-?mails?|outreach|copy ?writ\w*|rewrite (the )?(text|copy)|blog post|newsletter|"
     r"humani[sz]e|sounds? (like )?ai|linkedin post|proposal)\b", ["humanizer:humanizer"], None),
    ("Code review", r"\b(review (this|my|the) (code|pr|diff|change|commit)|code review|over-?engineer\w*)\b",
     ["ponytail:ponytail-review"], "ponytail@ponytail"),
    ("Office files", r"\.(pdf|docx|xlsx|pptx)\b|\b(pdf|word doc|spreadsheet|excel|powerpoint|slide deck)\b",
     ["pdf / docx / xlsx / pptx (match the file type)"], None),
    ("Image / video generation", r"\b(generate|make|create)\b.{0,20}\b(image|photo|video|illustration)s?\b",
     ["open-higgsfield (CLAUDE.md)"], None),
]
MAX = 2


def enabled_plugins(cwd):
    on = {}
    files = [Path.home() / ".claude/settings.json"]
    root = Path(cwd)
    for p in [root, *root.parents]:
        if (p / ".claude").is_dir() or (p / ".git").exists():
            files += [p / ".claude/settings.json", p / ".claude/settings.local.json"]
            break
    for f in files:  # later files win, like Claude Code's own precedence
        try:
            on.update(json.loads(f.read_text()).get("enabledPlugins") or {})
        except Exception:
            pass
    return {k for k, v in on.items() if v}


# Turns Claude Code starts itself (agent reports, other sessions, shell output): the hook fires on these too.
AUTO = ("Another Claude session sent", "This session is being continued", "<task-notification", "<side-sessions-event",
        "<ci-monitor-event", "<bash-", "<local-command", "[Usage limit", "[Earlier usage")


# Work on the site itself; only then does the project type matter (not for "commit and push").
WEB_WORK = (r"\b(re-?design\w*|restyle|layout|hero|header|footer|nav(bar|igation)?|menu|sections?|pages?|homepage|landing|templates?|"
            r"theme|blocks?|components?|buttons?|forms?|slider|carousel|gallery|banner|popup|modal|css|styl(e|es|ing)|fonts?|"
            r"colou?rs?|spacing|responsive|mobile|products?|collections?|cart|checkout|widgets?|shortcodes?|plugin|front-?end|"
            r"website|site|store|shop)\b")
GIT_ONLY = r"\W*(ok |now |please )*(commit|push|merge|pull|release|tag)\b"
NOT_WEB = {"Copy / outreach writing", "Office files", "Image / video generation", "Code review"}
PROJECT = {"wordpress": "WordPress", "shopify": "Shopify"}  # kind -> its category in ROUTES


def project_kind(cwd):
    """wordpress, shopify, custom or None, from the files in cwd and its parents up to the git root."""
    def has(d, *globs):
        return any(next(d.glob(g), None) for g in globs)

    def says(d, glob, rx):
        return any(re.search(rx, f.open(errors="ignore").read(8192), re.I) for f in d.glob(glob) if f.is_file())

    kind = None
    for d in [Path(cwd), *Path(cwd).parents]:
        if d in (Path.home(), Path(d.anchor)):
            break
        root = (d / ".git").exists()
        sub = ("", "*/") if root else ("",)  # a repo may keep the site one folder down
        if (has(d, *(s + g for s in sub for g in ("wp-config*.php", "wp-load.php", "wp-content")))
                or says(d, ".lando.yml", r"recipe:\s*wordpress") or says(d, "style.css", r"^\W*Theme Name:")
                or says(d, "*.php", r"(?m)^\W*Plugin Name:")):
            return "wordpress"
        if has(d, *(s + g for s in sub for g in ("layout/theme.liquid", "shopify.app*.toml", "shopify.extension.toml"))):
            return "shopify"
        if has(d, "astro.config.*", "vite.config.*", "next.config.*", "nuxt.config.*", "svelte.config.*", "index.html"):
            kind = "custom"  # keep looking: a WordPress theme may have its own Vite folder
        if root:
            break
    return kind


def plugin_root(plugin):
    try:
        f = Path.home() / ".claude/plugins/installed_plugins.json"
        return Path(json.loads(f.read_text())["plugins"][plugin][0]["installPath"])
    except Exception:
        return None


def load_line(skills, plugin, plugins):
    """How to load these skills: the Skill tool, or Read for the ones whose plugin is off here. Empty if none can load."""
    root = plugin_root(plugin) if plugin and plugin not in plugins else None
    call, read = [], []
    for s in skills:
        if ":" not in s or not plugin or plugin in plugins:
            call.append(f"`{s}`")
        elif root and (f := root / "skills" / s.split(":")[1] / "SKILL.md").is_file():
            read.append(f"`{f}`")
    out = []
    if call:
        out.append(f"Skill {call[0]}" + (f", then {', '.join(call[1:])} if relevant" if call[1:] else ""))
    if read:
        out.append(f"Read {read[0]} and follow it like a skill" + (f" (also {', '.join(read[1:])} if relevant)" if read[1:] else "")
                   + f"; `skills/...` and `${{CLAUDE_PLUGIN_ROOT}}` in it mean `{root}`")
    return "; then ".join(out)


def route(prompt, plugins, kind=None):
    prompt = re.sub(r"<system-reminder>.*?</system-reminder>", "", prompt, flags=re.S).strip()
    if prompt.startswith(("/", *AUTO)):  # "/": the user already chose a command or skill
        return ""
    if len(prompt) > 1500:  # a long brief names its topic at the start or the end; the middle mentions everything
        prompt = prompt[:1000] + "\n" + prompt[-500:]
    prompt = re.sub(r"https?://\S+|\S*/\S*/\S*|\b[\w.-]+\.(org|com|net)\b", " ", prompt)  # names inside URLs and paths
    hits = [r for r in ROUTES if re.search(r[1], prompt, re.I)]
    lines, mine = [], PROJECT.get(kind)
    web = re.search(WEB_WORK, prompt, re.I) and all(r[0] not in NOT_WEB for r in hits) or any(r[0] not in NOT_WEB for r in hits)
    if kind and web and not re.match(GIT_ONLY, prompt, re.I):
        if mine:
            _, _, skills, plugin = next(r for r in ROUTES if r[0] == mine)
            lines.append(f"- This is a {mine} project (seen from its files): {load_line(skills, plugin, plugins)}.")
        else:
            lines.append("- This is a custom site, not WordPress or Shopify (seen from its files): Skill `web-dev-standards`.")
    limit = MAX + len(lines)  # the project line comes on top
    for cat, _, skills, plugin in hits:
        if cat == mine or len(lines) >= limit:
            continue
        how = load_line(skills, plugin, plugins)
        if how:
            lines.append(f"- {cat}: {how}.")
    if not lines:
        return ""
    return ("MANDATORY skill routing for this prompt: before any other tool call, load each skill named below that is "
            "not already loaded this session (Skill tool, or Read where a file is given). Do not start the task until "
            "they are loaded. Skip one only if the prompt is plainly not about that topic.\n" + "\n".join(lines))


def main():
    try:
        data = json.load(sys.stdin)
        cwd = data.get("cwd") or os.getcwd()
        out = route(data.get("prompt", ""), enabled_plugins(cwd), project_kind(cwd))
        if out:
            print(out)
    except Exception:
        pass
    return 0


def _test():
    allp = {r[3] for r in ROUTES if r[3]}
    assert "`claude-seo:seo`" in route("set up the seo and aeo for this website", allp)
    # the project type decides, without naming the platform; the platform is named once
    for p in ("make the header bigger", "redesign the homepage", "the contact form is broken"):
        assert "wordpress-router" in route(p, allp, "wordpress"), p
        assert "shopify-plugin:shopify" in route(p, allp, "shopify"), p
        assert "custom site" in route(p, allp, "custom") and "wordpress-router" not in route(p, allp, "custom"), p
    assert "`hallmark`" in route("redesign the homepage", allp, "wordpress")
    assert route("add an ACF field to the WordPress theme", allp, "wordpress").count("wordpress-router") == 1
    for p in ("commit and push the header changes", "what time is it", "draft cold emails about my website"):
        assert "project (seen" not in route(p, allp, "wordpress"), p
    assert "`debug`" in route("the contact form is broken", allp)
    assert "`hallmark`" in route("build a landing page for a dentist", allp)
    assert "`humanizer:humanizer`" in route("draft cold emails for 20 leads", allp)
    assert "wordpress-router" in route("add an ACF field to the WordPress theme", allp)
    assert "`website-qa`" in route("run a complete website QA audit: animation, SEO, broken links", allp)
    assert "`website-qa`" in route("test the entire website before launch", allp)
    assert "`website-qa`" not in route("audit the SEO of the entire website", allp)
    assert "`website-qa`" not in route("brief the qa agent for this task", allp)
    assert route("/orchestrate fix it", allp) == ""
    assert route("rename this variable", allp) == ""
    # real false positives: messages nobody typed, and topic words that are not the topic
    for auto in ("<task-notification>\n<summary>the contact form is broken</summary>", "Another Claude session sent a message:\nthe WordPress build fails",
                 "<system-reminder>\nfix the bug in the Shopify theme\n</system-reminder>", "<bash-input>wp plugin list</bash-input>"):
        assert route(auto, allp) == "", auto
    for p in ("show me the latest changes from this week", "is https://example.com/careers/wordpress-developer-job a good job",
              "my wordpress.org username", "email agencies that do WordPress, Shopify and PHP", "add an error color and a 500 px column",
              "handle the one exception if a backup fails", "make it look like liquid glass", "i dont work at my old job", "Make a list. " + "x " * 700 + "broken links in WordPress " + "y " * 400):
        assert route(p, allp) == "", p
    for p in ("the submit is not working here", "fix the bug in the menu", "this error appears when I log in", "the build fails on CI", "the app crashed again"):
        assert "`debug`" in route(p, allp), p
    assert "shopify-plugin:shopify" in route("add a metafield to the Shopify theme", allp)
    assert "wordpress-router" in route("update the wp theme footer", allp)
    assert "`debug`" in route("<system-reminder>\nx\n</system-reminder>\nthe menu is broken", allp)
    assert route("seo bug error broken accessibility lcp", allp).count("\n- ") == MAX
    print("ok")


if __name__ == "__main__":
    if sys.argv[1:] == ["--test"]:
        _test()
    else:
        sys.exit(main())
