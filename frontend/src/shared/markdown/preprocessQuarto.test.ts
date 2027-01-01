import { describe, expect, it } from 'vitest';
import { createSlugger, preprocessQuarto, stripInlineMarkdown } from './preprocessQuarto';

describe('stripInlineMarkdown', () => {
  it('removes inline code, links, bold, italic, and HTML tags', () => {
    const input =
      '  **Жирний** і __ще__, *курсив* та _інший_, `code()`, [Посилання](https://kse.ua) <span>tag</span>  ';
    expect(stripInlineMarkdown(input)).toBe('Жирний і ще, курсив та інший, code(), Посилання tag');
  });
});

describe('createSlugger', () => {
  it('slugifies Cyrillic text and appends numeric suffixes for duplicates', () => {
    const slug = createSlugger();
    expect(slug('Цикл `while`: приклади!')).toBe('цикл-while-приклади');
    expect(slug('Цикл **while**: приклади?')).toBe('цикл-while-приклади-2');
    expect(slug('Цикл while: приклади')).toBe('цикл-while-приклади-3');
  });

  it('uses "section" fallback for empty, punctuation-only, or hyphen-only headings', () => {
    const slug = createSlugger();
    expect(slug('***')).toBe('section');
    expect(slug('!!!')).toBe('section-2');
    expect(slug('---')).toBe('section-3');
    expect(slug('')).toBe('section-4');
    expect(slug('- hello -')).toBe('hello');
  });

  it('keeps state isolated between slugger instances', () => {
    const first = createSlugger();
    const second = createSlugger();
    expect(first('Вступ')).toBe('вступ');
    expect(first('Вступ')).toBe('вступ-2');
    expect(second('Вступ')).toBe('вступ');
  });
});

describe('preprocessQuarto', () => {
  it('parses frontmatter with BOM, CRLF, and quoted values', () => {
    const raw = '\ufeff---\r\ntitle: "Змінні та типи"\r\nsubtitle: \'Практична 1\'\r\n---\r\n\r\nТекст';
    const result = preprocessQuarto(raw, 'be');
    expect(result.title).toBe('Змінні та типи');
    expect(result.subtitle).toBe('Практична 1');
    expect(result.body.trim()).toBe('Текст');
  });

  it('transforms callout fenced divs with explicit and inferred titles', () => {
    const raw = [
      '::: {.callout-note title="Підказка" collapse="true" appearance="minimal"}',
      'Корисний текст.',
      ':::',
      '',
      '::: {.callout-warning}',
      '## Важливий заголовок',
      'Деталі попередження.',
      ':::',
    ].join('\n');

    const { body } = preprocessQuarto(raw, 'be');
    expect(body).toContain(
      '<quarto-callout data-variant="note" data-title="Підказка" data-collapse="true" data-appearance="minimal">',
    );
    expect(body).toContain('Корисний текст.\n\n</quarto-callout>');
    expect(body).toContain('<quarto-callout data-variant="warning" data-title="Важливий заголовок">');
    expect(body).toContain('Деталі попередження.\n\n</quarto-callout>');
    expect(body).not.toContain('## Важливий заголовок');
  });

  it('transforms panel-tabset and ignores headings inside fenced code blocks', () => {
    const raw = [
      '::: {.panel-tabset}',
      '### Python',
      '```python',
      '### не вкладка',
      'print(1)',
      '```',
      '',
      '### `Bash`',
      'echo hi',
      ':::',
    ].join('\n');

    const { body } = preprocessQuarto(raw, 'be');
    expect(body).toContain('<quarto-tabset>');
    expect(body).toContain('<quarto-tab data-label="Python">');
    expect(body).toContain('<quarto-tab data-label="Bash">');
    expect(body).toContain('### не вкладка');
    expect(body).not.toContain('data-label="не вкладка"');
  });

  it('wraps standalone consecutive .column blocks in <quarto-columns>', () => {
    const raw = [
      '::: {.column}',
      'Ліва колонка',
      ':::',
      '',
      '::: {.column}',
      'Права колонка',
      ':::',
    ].join('\n');

    const { body } = preprocessQuarto(raw, 'be');
    expect(body).toContain('<quarto-columns>');
    expect(body.match(/<quarto-column>/g)).toHaveLength(2);
    expect(body).toContain('</quarto-columns>');
  });

  it('does not treat ::: inside fenced code blocks as closing a callout', () => {
    const raw = [
      '::: {.callout-tip title="Приклад"}',
      '```markdown',
      ':::',
      '```',
      'Після коду.',
      ':::',
    ].join('\n');

    const { body } = preprocessQuarto(raw, 'be');
    expect(body).toContain('<quarto-callout data-variant="tip" data-title="Приклад">');
    expect(body).toContain('Після коду.');
    expect(body.match(/<\/quarto-callout>/g)).toHaveLength(1);
  });

  it('normalizes {pyodide} and metadata fences and strips #| directives', () => {
    const raw = [
      '```{pyodide}',
      '#| autorun: true',
      '#| echo: true',
      '',
      'x = 2 + 2',
      'print(x)',
      '```',
      '',
      '```{.csv filename="data.csv" .collapsed}',
      'a,b',
      '1,2',
      '```',
    ].join('\n');

    const { body } = preprocessQuarto(raw, 'be');
    expect(body).toContain('```pyodide|autorun=true\n\nx = 2 + 2\nprint(x)\n```');
    expect(body).not.toContain('#| autorun: true');
    expect(body).not.toContain('#| echo: true');
    expect(body).toContain('```csv|filename=data.csv|collapsed=true\na,b\n1,2\n```');
  });

  it('extracts unique h2/h3 headings while skipping code fences, h1/h4, and tabsets', () => {
    const raw = [
      '# Назва сторінки',
      '## Огляд',
      '### `Підрозділ`',
      '#### Дрібний заголовок',
      '## Огляд',
      '```python',
      '## коментар у коді',
      '```',
      '::: {.panel-tabset}',
      '## Вкладка A',
      'Текст A',
      '## Вкладка B',
      'Текст B',
      ':::',
    ].join('\n');

    const { headings } = preprocessQuarto(raw, 'be');
    expect(headings).toEqual([
      { id: 'огляд', text: 'Огляд', level: 2 },
      { id: 'підрозділ', text: 'Підрозділ', level: 3 },
      { id: 'огляд-2', text: 'Огляд', level: 2 },
    ]);
  });
});
