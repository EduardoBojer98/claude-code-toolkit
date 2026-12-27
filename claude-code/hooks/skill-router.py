#!/usr/bin/env python3
"""UserPromptSubmit hook: match the prompt to a task category and tell Claude which skill to load first.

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

# (category, prompt regex, skills to call in order, plugin that provides them or None, enable-plugins profile)
ROUTES = [
    # First: a long QA brief also mentions SEO, animation and bugs, and only MAX routes are named.
    ("Website QA", r"\b(website[- ]qa|qa (audit|pass|test(ing)?|report)|(full|complete|website|site) qa|quality assurance|"
     r"qa (the|this|my|our) .{0,30}(site|website|store|shop)|(production|release|launch)[- ]readiness|"
     r"test (the |this |my |our )?(whole|entire|full|complete) (web ?site|site|store)|cross-?browser test\w*)\b",
     ["website-qa"], None, None),
    ("SEO / AEO / GEO", r"\b(seo|aeo|geo\b|answer engine|generative engine|ai overviews?|llms\.txt|schema(\.org)? markup|"
     r"json-?ld|structured data|meta (title|description)s?|sitemap|robots\.txt|search console|rank(ing)?s?\b|keywords? research|"
     r"backlinks?|hreflang|serp)", ["claude-seo:seo", "claude-seo:seo-geo"], "claude-seo@agricidaniel-claude-seo", "seo"),
    ("WordPress", r"\b(wordpress(?!\s*(,|·|(and|or|/) shopify|agenc|developer))|wp[- ](cli|admin|content|config|theme|plugin|site|block|starter)s?|elementor|acf|scf|woocommerce|gutenberg|block theme|codemate starter)\b",
     ["web-dev-standards", "wordpress-official-agent-skills:wordpress-router"],
     "wordpress-official-agent-skills@wordpress-official-agent-skills", "wordpress"),
    ("Shopify", r"(?<!, )(?<!and )(?<!or )\bshopify\b(?!\s*(,|·|(and|or|/) \w+|agenc|developer))|\b(liquid (theme|template|section|snippet|file|code)s?|metafields?|metaobjects?|theme check)\b", ["web-dev-standards", "shopify-plugin:shopify"],
     "shopify-ai-toolkit@claude-plugins-official", "shopify"),
    ("Cloudflare", r"\b(cloudflare|wrangler|workers?\.dev|durable objects?|turnstile)\b", ["cloudflare:cloudflare"],
     "cloudflare@claude-plugins-official", "cloudflare"),
    ("GSAP animation", r"\b(gsap|scrolltrigger)\b", ["gsap-skills:gsap-core"], "gsap-skills@gsap-skills", "motion"),
    ("Animation / motion", r"\b(animat\w+|motion|transitions?|micro-?interactions?|easing|parallax)\b",
     ["improve-animations"], None, None),
    ("New design / page", r"\b((build|design|create|make)\b.{0,30}\b(landing page|website|homepage|home page|site|page|hero|portfolio)|"
     r"redesign|looks? (generic|ai|templated|bad|cheap))", ["web-dev-standards", "hallmark"], None, None),
    ("Design critique / polish", r"\b(polish|critique|audit the (ui|design)|ui review|design review|design system|design\.md)\b",
     ["impeccable"], None, None),
    ("Performance / Core Web Vitals", r"\b(core web vitals|cwv|lcp|inp|cls|lighthouse|page ?speed|slow (page|site|load))\b",
     ["modern-web-guidance:modern-web-guidance", "web-dev-standards"], None, None),
    ("Accessibility", r"\b(accessib\w+|a11y|wcag|screen ?readers?|aria|contrast ratio|keyboard nav\w*)\b",
     ["web-dev-standards", "modern-web-guidance:modern-web-guidance"], None, None),
    ("Bug / failure", r"\b(bugs? (in|on|with|when|where)|(fix|this|the|a|another|found a) bug\b|"
     r"(is|are|was|it'?s|its|still|got|looks?|behaves) (\w+ )?broken|broken (again|now|on|in|after)|(?<!what )(is|are|still) not working|"
     r"(doesn'?t|didn'?t|stopped) work(ing)?|(it|app|page|site|build|tests?|deploy|install|ci|form) (is |are |keeps? |still )?(fail(s|ed|ing)?|crash(es|ed|ing)?)|"
     r"(this|gets?|getting|got|gives?|throws?|shows?|fatal|returned) (me )?(an? |this )?error|error: |uncaught|stack ?trace|"
     r"(http|error|status) 500|500 (error|internal))",
     ["debug"], None, None),
    ("Security / deploy", r"\b(security (scan|review|audit)|vulnerab\w+|before (deploy|release|launch)|go live|pentest)\b",
     ["web-dev-standards"], None, None),
    ("Copy / outreach writing", r"\b(cold e-?mails?|outreach|copy ?writ\w*|rewrite (the )?(text|copy)|blog post|newsletter|"
     r"humani[sz]e|sounds? (like )?ai|linkedin post|proposal)\b", ["humanizer:humanizer"], None, None),
    ("Code review", r"\b(review (this|my|the) (code|pr|diff|change|commit)|code review|over-?engineer\w*)\b",
     ["ponytail:ponytail-review"], "ponytail@ponytail", None),
    ("Office files", r"\.(pdf|docx|xlsx|pptx)\b|\b(pdf|word doc|spreadsheet|excel|powerpoint|slide deck)\b",
     ["pdf / docx / xlsx / pptx (match the file type)"], None, None),
    ("Image / video generation", r"\b(generate|make|create)\b.{0,20}\b(image|photo|video|illustration)s?\b",
     ["open-higgsfield (CLAUDE.md)"], None, None),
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


def route(prompt, plugins):
    prompt = re.sub(r"<system-reminder>.*?</system-reminder>", "", prompt, flags=re.S).strip()
    if prompt.startswith(("/", *AUTO)):  # "/": the user already chose a command or skill
        return ""
    if len(prompt) > 1500:  # a long brief names its topic at the start or the end; the middle mentions everything
        prompt = prompt[:1000] + "\n" + prompt[-500:]
    prompt = re.sub(r"https?://\S+|\S*/\S*/\S*|\b[\w.-]+\.(org|com|net)\b", " ", prompt)  # names inside URLs and paths
    lines = []
    for cat, rx, skills, plugin, profile in ROUTES:
        if not re.search(rx, prompt, re.I):
            continue
        if plugin and plugin not in plugins:
            if profile:
                own = [s for s in skills if ":" not in s]  # skills that don't come from the plugin still load
                lines.append(f"- {cat}: " + (f"Skill `{own[0]}`. " if own else "")
                             + "The plugin for this is off in this project. Tell the user once: "
                             f"`bash ~/Documents/projects/claude-setup/claude-code/enable-plugins.sh {profile} .` "
                             f"then a new session; meanwhile use the skills that are on.")
            continue
        lines.append(f"- {cat}: Skill `{skills[0]}`"
                     + (f", then `{'`, `'.join(skills[1:])}` if relevant" if len(skills) > 1 else "") + ".")
        if len(lines) >= MAX:
            break
    if not lines:
        return ""
    return ("MANDATORY skill routing for this prompt: before any other tool call, call the Skill tool for each "
            "skill named below that is not already loaded this session. Do not start the task until they are "
            "loaded. Skip one only if the prompt is plainly not about that topic.\n" + "\n".join(lines))


def main():
    try:
        data = json.load(sys.stdin)
        out = route(data.get("prompt", ""), enabled_plugins(data.get("cwd") or os.getcwd()))
        if out:
            print(out)
    except Exception:
        pass
    return 0


def _test():
    allp = {r[3] for r in ROUTES if r[3]}
    assert "`claude-seo:seo`" in route("set up the seo and aeo for this website", allp)
    assert "enable-plugins.sh cloudflare" in route("deploy with wrangler", set())
    off = route("improve SEO meta descriptions", set())
    assert "claude-seo:seo" not in off and "enable-plugins.sh seo" in off
    off = route("add an ACF field to the WordPress theme", set())
    assert "Skill `web-dev-standards`" in off and "enable-plugins.sh wordpress" in off and "wordpress-router" not in off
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
