---
name: generate-practice
description: End-to-end automated generation of practical session Markdown files (.md) in Ukrainian for Python programming courses (BE, EBD, Math) with independent Educational Critic subagent review and content/courses.yaml registration. Supports standard-coding and tooling-setup archetypes. Invoked as /generate-practice <prompt>.
---

# Skill: Generate Practice Module (`/generate-practice`)

This skill automates creating, critiquing, refining, and registering practical session materials (`.md`) across university Python programming courses. It identifies the **Practice Archetype**, generates the draft, runs an independent **educational-critic** subagent review loop, and registers (or keeps as draft) the module in [`content/courses.yaml`](../../../content/courses.yaml).

---

## 1. Input Analysis & Archetype Detection

1. **Course and Topic Identification**:
   - Parse the prompt to determine the target course (`content/courses/be/`, `content/courses/ebd/`, `content/courses/math/`, or any course in `content/courses.yaml`) and topic.
   - If ambiguous, ask for clarification.
2. **Practice Archetype Selection**:
   - **Archetype 1: `standard-coding`** (Functions, Loops, OOP, Collections, APIs, Data Handling).
   - **Archetype 2: `tooling-setup`** (IDE Setup, Git & GitHub, Terminal/CLI, Virtual Environments). Benchmarks: [`content/courses/ebd/git/git-ps.md`](../../../content/courses/ebd/git/git-ps.md) and [`content/courses/ebd/ide-variables-operations/ide-setup-ps.md`](../../../content/courses/ebd/ide-variables-operations/ide-setup-ps.md).
3. **Guidelines**:
   - Read and follow [`.agents/content/global_context.md`](../../content/global_context.md), [`.agents/content/pedagogical_flow.md`](../../content/pedagogical_flow.md), [`.agents/content/markdown_standards.md`](../../content/markdown_standards.md), and [`.agents/content/practice_template.md`](../../content/practice_template.md).
4. **Language Rule**:
   - **CRITICAL**: All generated `.md` content **MUST be 100% in Ukrainian**.

---

## 2. Draft Generation (`educational-designer`)

### Path A: `standard-coding` Draft
- Minimal YAML frontmatter (`title` 2–4 words, optional `subtitle`).
- `## 📚 Вступ` + `## 📌 План заняття:` + `## 📝 Cheat Sheet` (1–2 selective ```` ```{pyodide} ```` self-contained demos with explicit variables; optional `#| autorun: true` when immediate output helps pedagogy; imported packages auto-load from `import`).
- `## 🏃‍♂️ Warm Up` (zero new syntax).
- Paired `### 👨‍💻 Live Coding N` + `### 🛠 Guided Practice` (Context, Input, Expected Output; no solutions).
- `## 🐛 Bug Hunter` (in the middle, `::: {.panel-tabset}` with neutral `### Баг 1`, `### Баг 2` titles).
- `## 🏆 Capstone` (only in the final file of a multi-practice topic).
- Clear `##` / `###` headings so every topic/task gets an `#anchor` in TOC and indexes cleanly in `Ctrl+K` search.

### Path B: `tooling-setup` Draft
- Minimal YAML frontmatter (`title`, optional `subtitle`).
- Intuitive mental models / analogies (e.g. Git as camera, branch as draft notebook).
- Mermaid diagrams (```` ```mermaid ```` `flowchart LR` or `gitGraph`).
- Numbered step-by-step sections (`## 1️⃣`, `## 2️⃣`, ...).
- OS-specific callouts (`::: {.callout-important title="Критично важливо для користувачів Windows!"}`).
- Actionable verification commands (`python --version`, `git --version`).
- Hands-on milestones (Fork -> Clone -> Branch -> Greeting script -> Commit -> Push).
- Media stored under `frontend/public/courses/<course_slug>/sources/<file>` and referenced as `![Alt](/courses/<course_slug>/sources/<file>)` or `sources/<file>` (or `![[Screenshot Placeholder: Description]]()`).

---

## 3. Review & Refinement Loop (`educational-critic`)

Spawn **`educational-critic`** as an **independent read-only subagent** via `invoke_subagent` (never simulate the critic inline) using [critic_checklist.md](./references/critic_checklist.md):

```text
Maximum Loop Iterations: 3
```

### Loop Execution:
- If critic returns `REVISION REQUIRED`: fix every Tier 1 blocker and actionable directive, then re-submit to `educational-critic`.
- Stop when `APPROVED` or 3 iterations are reached.

---

## 4. Registration & Local Verification

1. **Write File**: Save to `content/courses/<course_slug>/<topic>/<file-name>.md`.
2. **Register in [`content/courses.yaml`](../../../content/courses.yaml)**:
   - **Publish immediately**: add the module slug without `.md` (e.g. `loops/for-loops-ps`) under the appropriate `section:`.
   - **Add as hidden draft**: leave unregistered — `gen:courses` auto-discovers it as `visible: false` (previewable by staff and publishable later in `/admin?tab=modules`).
3. **Validate Locally** (from `frontend/`, proportional):
   - Skip full `npm run build` for minor wording/typo edits in existing `.md` files.
   - Run `npm run gen:courses && npm run build` for new modules, frontmatter edits, or `content/courses.yaml` changes (or `npm run dev` to preview on `http://localhost:5173`).
4. **Present Summary**: Deliver a concise walkthrough report with clickable links.
   - **REMINDER**: Never execute `git commit`, `git tag`, or `git push` without explicit user permission.
