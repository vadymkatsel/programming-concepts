# Educational Critic Audit Checklist

This checklist is used by the **educational-critic** subagent to evaluate generated `.md` practical session files across both practice archetypes (`standard-coding` and `tooling-setup`).

---

## 1. Tier 1: Universal Binary Blocker Checks (Pass / Fail for ALL Archetypes)

- [ ] **Language Rule (Ukrainian Only)**:
  - All student-facing prose, explanations, task scenarios, callouts, and hints are written 100% in natural Ukrainian.
- [ ] **Minimal YAML Frontmatter & Concise `title:`**:
  - Contains only `title` (required, 2–4 words for left sidebar clarity) and optional `subtitle`.
- [ ] **AST Strictness (Backtick Rules)**:
  - NO ordinary human language words are wrapped in backticks (e.g., `рядок`, `число`, `функція`, `параметр`, `коміт` are forbidden in prose).
  - NO backtick clutter around plain numbers, names, inline lists/dicts, or dictated function signatures in task descriptions.
  - Backticks are used EXCLUSIVELY for valid Python identifiers, functions, keywords, methods, variables, terminal commands (`python --version`), or syntactic signatures using standard English Python identifiers (`item in lst`, `lst[start:stop]`).
- [ ] **No English Duplicate Translations**:
  - NO redundant English translations in brackets for basic programming terms (e.g., `список (list)`, `словник (dictionary)`).
- [ ] **List Formatting (Tight Lists & Preceding Spacing)**:
  - EXACTLY ONE blank line exists before the list begins (including immediately after bold lead-ins like `**Вхідні дані:**`, `**Очікуваний результат:**`, `де:`).
  - NO blank lines between list items (`- ` or `1. `).
- [ ] **Input Data Formatting (When applicable)**:
  - Single simple primitive: inline on the same line without bullet points (`**Вхідні дані:** вартість замовлення 450 грн`).
  - Single collection or code snippet: standard static ```` ```python ```` code block on next line without bullet points.
  - Multiple distinct variables: tight bulleted list with an empty line before the first item.
  - NO assignment statements (`price = 1200`) and NO redundant parenthetical clarifications like `(у гривнях)`, `(грн)`, `(відповідь "так" або "ні")`.
- [ ] **Zero Solution Exposure (Zero Solution Tolerance)**:
  - NO complete solutions or answers exposed to students.
- [ ] **Expected Output (`**Очікуваний результат:**`)**:
  - Only describes final output format and values.
  - Contains ZERO algorithmic implementation hints or syntax spoon-feeding.
- [ ] **Pyodide Interactivity & Fence Syntax**:
  - Interactive Python blocks use exact fence tag ```` ```{pyodide} ```` (or ```` ```pyodide ````) with valid runnable Python.
  - Cheat Sheet `{pyodide}` demos (especially those with `#| autorun: true`) declare explicit variables so they run cleanly without requiring `input()`. Tasks using `input()` live in static ```` ```python ```` blocks for local IDE execution.
- [ ] **Media Paths & TOC/Search Heading Structure**:
  - Media/download links point to `/courses/<course_slug>/sources/<file>` or relative `sources/<file>` (or valid `![[Screenshot Placeholder: ...]]()`).
  - Long practices are broken into clear `##` / `###` headings so every topic/task gets an `#anchor` in TOC and indexes cleanly in `Ctrl+K` search.

---

## 2. Tier 2: Archetype-Specific Pedagogical Audit

### A. For `standard-coding` (Functions, Loops, OOP, Data Handling, etc.)
- [ ] **Introduction & Plan**: `## 📚 Вступ` + `## 📌 План заняття:`.
- [ ] **Cheat Sheet**: `## 📝 Cheat Sheet` concise summary with runnable atomic examples (1–2 selective `{pyodide}` demos).
- [ ] **Warm Up**: `## 🏃‍♂️ Warm Up` relies ONLY on prior knowledge. ZERO new syntax.
- [ ] **Section Intros**: Every `##` topic section opens with a 1–2 sentence conceptual bridge explaining why before `### 👨‍💻 Live Coding`.
- [ ] **Live Coding & Guided Practice Pairs**:
  - `### 👨‍💻 Live Coding N: [Назва]` — collaborative phrasing ("Ми").
  - `### 🛠 Guided Practice` — imperative phrasing ("Напишіть", "Створіть").
  - Students write code from scratch; no syntax spoon-feeding.
- [ ] **Bug Hunter**:
  - Placed in the middle of the lesson wrapped in tabsets `::: {.panel-tabset}` without revealed answers. Tab titles are neutral (`### Баг 1`, `### Баг 2`) and do not spoil the cause or solution.
- [ ] **Progressive Complexity**:
  - Tasks form multi-step data processing pipelines (iterating -> cleaning -> validating -> slicing/parsing -> filtering/calculating -> reporting) rather than 1–2 line isolated toy problems.
  - Complexity steadily increases across learning cycles up to the comprehensive Capstone, without convoluted math/algorithmic puzzles.
- [ ] **Capstone**: Single capstone at the very end of the final practice file of the topic (forbidden in earlier foundational parts).

### B. For `tooling-setup` (IDE Setup, Git, CLI, Environments)
- [ ] **Intuitive Analogies**: Relatable mental models for abstract tools (e.g. Git as camera).
- [ ] **Mermaid Visuals**: Diagrams included using fenced ```` ```mermaid ```` blocks.
- [ ] **Numbered Steps**: Clean numbered headings (e.g. `## 1️⃣ Встановлення...`, `## 2️⃣ Налаштування...`).
- [ ] **Cross-Platform Guidance**: Clear callouts for OS differences (Windows PATH, macOS specifics).
- [ ] **Actionable Verification**: Terminal check commands provided (e.g. `python --version`, `git --version`).
- [ ] **Hands-On Milestones**: Interactive student actions (Fork -> Clone -> Branch -> Commit -> Push).
- [ ] **Exemptions Verified**: Correctly exempt from mandatory Bug Hunter and Live/Guided pairs.
