---
name: batch-generate-practice
description: End-to-end multi-practice curriculum orchestration across courses (BE, EBD, Math). Builds dependency DAGs, executes parallel/sequential subagent waves with on-demand prior-knowledge verification, maintains cross-module pedagogical coherence, and performs atomic content/courses.yaml registration. Invoked as /batch-generate-practice <prompt>.
---

# Skill: Batch Generate Practice Curriculum (`/batch-generate-practice`)

This skill orchestrates the generation of **multiple interconnected practical sessions (`.md`)** across university programming courses. Led by [`curriculum-orchestrator`](../../agents/curriculum-orchestrator.md), it analyzes course progression, constructs a dependency graph (DAG), executes waves of parallel or sequential generation using [`educational-designer`](../../agents/educational-designer.md) and [`educational-critic`](../../agents/educational-critic.md), enforces strict pedagogical coherence, and registers modules atomically in [`content/courses.yaml`](../../../content/courses.yaml).

---

## 1. Scope Analysis & On-Demand Prior Knowledge Verification

1. **Course & Scope Identification**:
   - Parse prompt to identify courses (`content/courses/be/`, `content/courses/ebd/`, `content/courses/math/`, or any course in `content/courses.yaml`) and all requested topics.
   - For each topic, determine its practice archetype:
     - **`standard-coding`**: Python syntax, algorithms, data structures, data analysis.
     - **`tooling-setup`**: Git/GitHub, IDE setup, Terminal, Virtual Environments.
2. **Linear Course Position**:
   - Open [`content/courses.yaml`](../../../content/courses.yaml) to determine the exact insertion point of the requested practices within the course sections.
3. **On-Demand Prior Knowledge Verification (Principle of Pedagogical Restraint)**:
   - **Baseline Primitives**: Assume students know basic primitives (`print()`, arithmetic `+`, `-`, `*`, `/`, `int`, `str`, `input()`, basic `if/else`) once past module 1 without reading previous files.
   - **Targeted Lookups (Only When in Doubt)**: If the designer is considering using a more advanced feature (e.g. list comprehensions, slicing with step, `.get()` defaults, nested loops, custom functions) in a practice's `Warm Up`:
     - Do NOT read all previous `.md` files.
     - Locate the specific candidate module slug in [`content/courses.yaml`](../../../content/courses.yaml).
     - Read **ONLY** its `## 📝 Cheat Sheet` section to confirm if that syntax was officially introduced.
   - **Rule**: If a construct was NOT explicitly introduced in prior modules, it is **strictly forbidden** in `Warm Up`. Never introduce advanced syntax prematurely.

---

## 2. Dependency Graph (DAG) & Wave Planning

Construct a generation plan following [batch_dag_template.md](./references/batch_dag_template.md):

1. **Classify Dependencies**:
   - **Parallel Nodes (Independent)**:
     - Practices across different courses.
     - Autonomous setup modules (`tooling-setup`) or standalone data topics.
     - Scheduled in `Wave 1` (run concurrently within the wave).
   - **Sequential Nodes (Parent-Child)**:
     - Practices where Topic B builds upon Topic A (e.g. List Basics ➔ List Methods).
     - Topic B is scheduled in `Wave 2` (after Topic A is fully approved).
2. **Formulate Execution Waves**:
   - `Wave 1`: All independent root practices.
   - `Wave 2`: Modules depending on `Wave 1`.
   - `Wave 3`: Modules depending on `Wave 2`.
3. **Establish Shared Domain & Narrative**:
   - Define a consistent business context, domain scenario, or cumulative dataset for related modules (e.g. e-commerce transactions, academic research, logistics) to maintain cohesive storytelling.

---

## 3. Wave Execution Loop (Designer + Critic)

Execute wave by wave:

```text
For each Wave:
  For each Practice in Wave:
    1. Prepare Context Contract:
       - Archetype (standard-coding / tooling-setup)
       - Target file path (content/courses/<course_slug>/<topic>/<file>.md)
       - Syntax boundary for Warm Up (prior Cheat Sheets)
       - Shared domain context
    2. Educational Designer generates .md draft following .agents/content/:
       - global_context.md (100% Ukrainian, no bracketed English terms)
       - pedagogical_flow.md (Warm Up -> Live Coding + Guided Practice -> Bug Hunter -> Capstone)
       - markdown_standards.md (minimal YAML, {pyodide}, AST backticks, tight lists, TOC/search headings)
    3. Educational Critic subagent (invoke_subagent, read-only) audits draft (up to 3 iterations):
       - Tier 1 binary blocker checks
       - Tier 2 archetype checks
       - Revisions applied until APPROVED
    4. Extract ## 📝 Cheat Sheet from approved practice for downstream child waves.
```

- **Parallelism**: Practices within the same wave with no mutual dependencies are generated concurrently.
- **Context Handoff**: Child practices receive the exact `Cheat Sheet` of their parent practices to enforce warm-up compliance.

---

## 4. Cross-Module Coherence & Deduplication Audit

Before updating configuration files:
1. **Deduplication**: Verify that Live Coding and Guided Practice exercises across the entire batch do not duplicate tasks or datasets.
2. **Pacing Continuity**: Ensure cognitive load increases smoothly across sequential practices.
3. **Warm Up Isolation**: Re-verify that no practice's `Warm Up` contains syntax introduced later in the batch.

---

## 5. Atomic Registration, Validation & Walkthrough

1. **Atomic `content/courses.yaml` Update**:
   - Gather all approved module slugs (without `.md`).
   - To publish immediately, update the relevant `section:` blocks in [`content/courses.yaml`](../../../content/courses.yaml) in a **single atomic edit**.
   - To keep modules as hidden drafts, leave them unregistered under `content/courses/<course_slug>/` (`gen:courses` auto-discovers them as `visible: false`).
2. **Local Build Validation** (from `frontend/`):
   - Run `npm run gen:courses && npm run build` to verify YAML syntax, frontmatter, search index, TypeScript, and production Vite bundle.
3. **Present Walkthrough Report**:
   - Output summary of all generated practices, files, wave progression, and validation statuses.
   - **REMINDER**: Never execute `git commit`, `git tag`, or `git push` without explicit user permission.
