# Markdown & Content Standards

Standards for authoring course module `.md` files rendered by the platform's Markdown engine (`frontend/src/shared/markdown/`).

## File Locations & Media Paths

- **Module files**: `content/courses/<course_slug>/<topic>/<file-name>.md` (active course slugs: `be`, `ebd`, `math`, or any course defined in [`content/courses.yaml`](../../content/courses.yaml)).
- **Media & downloads**: store images and downloadable assets in `frontend/public/courses/<course_slug>/sources/<file>` and reference them in Markdown as `![Опис](/courses/<course_slug>/sources/<file>)` or relative `sources/<file>`.
- **Course registration** in [`content/courses.yaml`](../../content/courses.yaml):
  - **Publish immediately**: add the module slug without `.md` (e.g., `loops/for-loops-ps`) under the appropriate `section:` in `content/courses.yaml`.
  - **Add as hidden draft**: save the `.md` file under `content/courses/<course_slug>/` without adding it to `content/courses.yaml`. The manifest generator auto-discovers unregistered files as drafts (`visible: false`), previewable by staff and publishable later in `/admin?tab=modules`.

## YAML Frontmatter

Every module `.md` file starts with a minimal YAML frontmatter block containing `title` (required) and `subtitle` (optional):

```yaml
---
title: "Назва теми"
subtitle: "Короткий підзаголовок"
---
```

- **`title` (required)**: Keep it short and crisp (ideally 2–4 words, e.g., `"Функції в Python"`, `"Словники в Python"`, `"List Comprehensions"`). Avoid long colon-separated subtitles in `title`, as the left course sidebar renders this field directly.
- **`subtitle` (optional)**: Concise line displayed under the main heading in the reader when extra context helps.

## Formatting Rules

- **Headers, TOC & Search (`Ctrl+K`)**: Use `##` for main sections and `###` for sub-sections. Structure long practices with clear `##` and `###` headings so every topic and task gets its own `#anchor` in the right-side table of contents and indexes cleanly in `Ctrl+K` search (`search-index.json`). Do NOT include code syntax (e.g. `map`, `*args`) in header titles — keep headings natural and descriptive (e.g., `"Анонімні функції та масова обробка"`).
- **Icons/Emojis**: Start main sections and sub-sections with an emoji rather than a number to make them visually distinct and engaging (e.g., `## 📚 Вступ`, `## 🧹 Очищення даних`, `### 👨‍💻 Live Coding 1: ...`). Do not use numbering like `1.`, `2.` for main headers in `standard-coding` practices.
- **Code Blocks & Selective `{pyodide}` Interactivity**:
  - **Selective `{pyodide}` Demos (Default 1–2 per `standard-coding` practice)**: Include **1–2 interactive ```` ```{pyodide} ```` blocks** (also accepts ```` ```pyodide ````) in the `## 📝 Cheat Sheet` ONLY where live execution and tinkering genuinely help students grasp a non-trivial mechanism (e.g., step-by-step unpacking of nested structures, comparing `if` filtering vs `if-else` replacement, or tracing loop state). Keep all other simple syntax illustrations in the Cheat Sheet as clean static ```` ```python ```` snippets.
  - **Exact Fence Tag & Optional `#| autorun: true`**: Always use ```` ```{pyodide} ```` (or ```` ```pyodide ````) for runnable Python cells. Code runs in an isolated Web Worker (15-second timeout) with an editable CodeMirror editor. Add `#| autorun: true` as the first line inside the fence ONLY when immediate visible output genuinely helps pedagogy (e.g., demonstrating a tricky output or comparing two approaches in `Cheat Sheet`). Cells with `#| autorun: true` execute lazily on scroll (without blocking initial page load) in a FIFO queue; cells without it run on `Run` click.
  - **Automatic Package Loading**: Imported scientific packages (`numpy`, `pandas`, `matplotlib`, etc.) are loaded automatically from `import` / `from ... import` statements inside the cell code.
  - **Self-Contained Cheat Sheet Demos**: Make `{pyodide}` snippets (especially those with `#| autorun: true`) immediately runnable with explicit variables declared in code (no `input()` prompt needed). Keep `input()`-driven tasks in static ```` ```python ```` blocks for local execution in the student's IDE/terminal.
  - **Mermaid Diagrams**: Write diagrams inside fenced ```` ```mermaid ```` blocks (`flowchart LR`, `gitGraph`, etc.).
  - **Static Code**: Use standard fenced ```` ```python ```` blocks for Bug Hunter, Live Coding / Guided Practice data snippets, theoretical syntax examples, and any code that uses `input()`.
- **Callouts & Hint Culture (Pedagogical Justification)**:
  - `::: {.callout-tip title="Підказка: ..."}` — methodical hints. Always use the Ukrainian title **«Підказка»** (or `title="Підказка: [Тема]"`), not «Порада».
    - **Permission ≠ Obligation**: Do not add callouts to every task. Standard exercises that directly apply covered material should be solved independently without hints.
    - **Real Pedagogical Value**: Add a tip only for a non-trivial trick, specific arithmetic (like `% 10` and `//= 10`), domain/math meaning, or a subtle pitfall.
    - **No Code Spoilers**: Hints must never give away ready lines of code or exact function call arguments (e.g., avoid `range(1, 9)`, `i += 1`, or ready boolean expressions). Guide thought rather than writing code for the student.
  - `::: {.callout-warning title="Увага: ..."}` — critical constraints, infinite-loop risks, or environment warnings.
  - `::: {.callout-important title="Важливо: ..."}` — key mandatory requirements or format rules.
  - `::: {.callout-note title="Примітка: ..."}` — reference notes or conceptual context.
  - Optional attributes supported on callouts: `collapse="true"` and `appearance="minimal"`.
- **Other Supported Directives**:
  - Tabsets: `::: {.panel-tabset}` with equal-level headings (`### Баг 1`, `### Баг 2`) inside.
  - Multi-column layouts: `:::: {.columns}` wrapping `::: {.column}` blocks.
  - Math: inline `$...$` and display `$$...$$` (KaTeX).
- **Placeholders**: When a screenshot or external asset is not ready yet, use `![[Screenshot Placeholder: Description of what should be here]]()`.
- **No Dividers**: Do not use Markdown horizontal dividers (`---`) between sections or blocks. Headers (`##`, `###`) provide sufficient visual separation.
- **Block Elements Spacing**: Always leave an empty line before and after block elements such as lists (`-`, `1.`), code blocks, and blockquotes (`>`). Crucially, an empty line MUST always precede the first list item, including after bold lead-ins (`**Вхідні дані:**`, `**Очікуваний результат:**`, `де:`).
- **Backticks & Inline Code (AST Strictness Rule)**: Inline code is permitted EXCLUSIVELY for Python syntactic elements (function names, methods, variables, data types, operators, e.g., `print()`, `len()`, `TOTAL_COUNT`, `.split()`) or CLI commands (`python --version`, `git status`).
  - **Syntax Signatures & Identifier Conventions**: In Cheat Sheet code blocks and inline syntax signatures, use standard Python identifiers (`lst`, `item`, `index`, `step`, `x`, `key`, `value`, e.g. `item in lst`, `lst[start:stop]`, `sum(lst)`). Never mix Cyrillic words into Python operators or method calls (forbid `значення in список`, `список[початок:кінець]`). Explain semantics in Ukrainian in surrounding prose.
  - **Critical Prohibition**: Never wrap ordinary human-language words in inline code formatting in regular prose (e.g., query, algorithm, condition, result). If a word is not a valid Python 3.11 token (or syntax signature placeholder), leave it as plain text.
  - **Zero Backtick Clutter in Task Descriptions (`Контекст`, `Вхідні дані`, `Очікуваний результат`)**: Never wrap plain numbers (write `1000 грн`, NOT `` `1000` грн ``), company/category names (write `DataCore`, `Enterprise`, NOT `` `"DataCore"` ``), dictionary key names in prose, or inline lists/dicts (NEVER write `` `[1200, 3500]` `` or `` `{"a": 1}` ``) in backticks. Never dictate custom function signatures or parameter names in backticks inside task descriptions (write naturally: `Напишіть функцію, яка приймає ціну та ставку податку за замовчуванням 20%`).
- **Input Data Formatting (`**Вхідні дані:**`)**:
  - **Single simple variable/constant**: Write inline on the same line (e.g., `**Вхідні дані:** вартість замовлення 450 грн`). Do NOT use bullet points.
  - **Single long collection (list, dict, etc.)**: Place it in a standard static ```` ```python ```` code block below the text. Do NOT use bullet points.
  - **Multiple distinct variables**: Use a tight bulleted list with an empty line before the first item.
  - **No Assignment Statements**: Specify pure domain quantities or values (e.g., `базова вартість: 1200 грн`), not ready-made assignment statements (`price = 1200`).
  - **No Redundant Parentheses**: Avoid unnecessary parenthetical clarifications such as `(у гривнях)`, `(грн)`, `(відповідь "так" або "ні")`, `(наприклад, 10 або 15)`.
- **List Density & Spacing (Tight Lists Only)**: Do not leave empty lines BETWEEN individual list items (`-` or `1.`). Leave exactly one empty line BEFORE the list begins and AFTER it ends.
- **Math Formulas & Typography (Display Equations)**: Keep `$$...$$` formulas compact and readable. Avoid cramming long sentences into `\text{...}` inside fractions. Use concise domain terms (e.g., `\frac{\text{Виторг} - \text{Вартість}}{\text{Вартість}}`) and explain each component below in a tight list after `де:`.

## Local Verification (Proportional)

Run from `frontend/`:
- **Skip full `npm run build`** for minor typo, wording, or spacing edits inside an existing `.md` module.
- **Run `npm run gen:courses && npm run build`** when adding/removing modules, editing `content/courses.yaml`, changing YAML frontmatter (`title`/`subtitle`), or finalizing a batch (validates YAML, frontmatter, search index, TypeScript, and Vite bundle).
- **Live preview in browser**: `npm run dev` (automatically runs `gen:courses` and `gen:search`, serves `http://localhost:5173`).
