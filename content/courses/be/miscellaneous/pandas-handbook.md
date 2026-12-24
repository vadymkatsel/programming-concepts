---
title: "Довідник з Pandas"
toc: true
lang: ua
engine: jupyter
page-layout: full
live:
  pyodide:
    packages:
      - pandas
      - numpy
---

## 💡 Як користуватися довідником

Це компактний практичний довідник для роботи з реальними даними у міні-проєкті. Тут зібрано найпотрібніші прийоми Pandas: очищення таблиць, робота з типами й датами, перебудова форми, об'єднання датасетів і розрахунок метрик. Кожен інтерактивний блок нижче можна редагувати та запускати прямо на сторінці, щоб одразу перевірити, як працює метод.

::: {.callout-note title="Примітка: де шукати методи самостійно"}
Усі можливості бібліотеки неможливо вмістити на одну сторінку. Якщо потрібна нестандартна операція, найшвидше перевірити довідку прямо в Google Colab через `df.pivot_table?` або `help(df.dropna)`, а також зазирнути в офіційну документацію на [pandas.pydata.org/docs/reference](https://pandas.pydata.org/docs/reference/index.html) за запитом на кшталт "pandas rename column" або "pandas pivot long to wide".
:::

## 📥 З API у таблицю та швидкий огляд

Після `response.json()` спосіб створення `DataFrame` залежить від структури відповіді API, а діагностика допомагає одразу побачити пропуски й неправильні типи:

| Задача | Код |
| :--- | :--- |
| Список словників у таблицю | `df = pd.DataFrame(records)` |
| Словник із ключами-датами або країнами | `df = pd.DataFrame.from_dict(data, orient="index").reset_index()` |
| Вкладений JSON у плоску таблицю | `df = pd.json_normalize(data)` |
| Перші рядки, розмір і назви колонок | `df.head(5)`, `df.shape`, `df.columns` |
| Типи даних `dtype` і кількість значень | `df.info()` |
| Базова статистика для числових колонок | `df.describe()` |
| Кількість пропусків у кожній колонці | `df.isna().sum()` |

## 🧹 Очищення даних

Перед змінами завжди робіть незалежну копію сирих даних через `df = df_raw.copy()` — це збереже вихідний результат API та прибере попередження `SettingWithCopyWarning`.

| Проблема в даних | Що робити |
| :--- | :--- |
| Пропуски `NaN` у критичних колонках | `df = df.dropna(subset=["date", "gdp"]).copy()` |
| Пропуски, які краще заповнити | `df["col"] = df["col"].fillna(df["col"].median())` або `.ffill()` |
| Дублікати рядків | `df = df.drop_duplicates(subset=["country", "year"]).copy()` |
| Числа прийшли як текст або `"N/A"` | `df["col"] = pd.to_numeric(df["col"], errors="coerce")` |
| Зайві пробіли чи символи в тексті | `df["col"].str.strip()`, `.str.replace("$", "", regex=False)` |
| Дати у вигляді тексту або мілісекунд | `pd.to_datetime(df["date"])`, `pd.to_datetime(df["ms"], unit="ms")` |
| Некоректні значення або викиди | `df = df[df["price"] > 0].copy()`, `df["col"].between(low, high)` |
| Незручні або зайві колонки | `df.rename(columns={...})`, `df.drop(columns=[...])` |

### 🧪 Експеримент: очищення брудної таблиці

Спробуйте змінити `dropna()` на `fillna()` або додати нові брудні рядки й перезапустити комірку:

```{pyodide}
#| autorun: true
#| edit: true
import pandas as pd

raw_records = [
    {"country": " Україна ", "year": "2023", "gdp_growth": "5.3", "price": "$1,200"},
    {"country": "Україна", "year": "2023", "gdp_growth": "5.3", "price": "$1,200"},
    {"country": "Польща", "year": "2023", "gdp_growth": "0.2", "price": "$1,850"},
    {"country": "Польща", "year": "2024", "gdp_growth": "N/A", "price": "$1,920"},
    {"country": "Німеччина", "year": "2023", "gdp_growth": "-0.3", "price": "$2,400"},
    {"country": "Німеччина", "year": "2024", "gdp_growth": None, "price": "$2,450"},
]

df = pd.DataFrame(raw_records)

# Очищаємо текст і перетворюємо числа
df["country"] = df["country"].str.strip()
df["year"] = pd.to_numeric(df["year"], errors="coerce").astype(int)
df["gdp_growth"] = pd.to_numeric(df["gdp_growth"], errors="coerce")
df["price"] = (
    df["price"]
    .str.replace("$", "", regex=False)
    .str.replace(",", "", regex=False)
    .astype(float)
)

# Прибираємо дублікати та пропуски
df = df.drop_duplicates(subset=["country", "year"])
df = df.dropna(subset=["gdp_growth"]).reset_index(drop=True)

print(df)
print("\nТипи колонок:\n", df.dtypes)
```

### 🧪 Експеримент: розбір дат і витягування періодів

Функція `pd.to_datetime()` перетворює текст на справжній тип дати, після чого через аксесор `.dt` легко витягти рік, місяць чи день тижня:

```{pyodide}
#| autorun: true
#| edit: true
import pandas as pd

df_dates = pd.DataFrame({
    "date": ["2026-11-01", "2026-11-03", "2026-11-02"],
    "usd_rate": [41.2, 41.6, 41.4],
})

df_dates["date"] = pd.to_datetime(df_dates["date"])
df_dates = df_dates.sort_values("date").reset_index(drop=True)
df_dates["month"] = df_dates["date"].dt.month
df_dates["weekday"] = df_dates["date"].dt.day_name()

print(df_dates)
```

## 🔄 Перебудова форми та об'єднання

### 📐 Країни в рядках, роки в колонках

Більшість статистичних API повертають дані у довгому форматі, де кожен рядок — це одна пара країна та рік. Щоб розгорнути їх у матрицю, використовують `.pivot()` або `.pivot_table()`, для зворотного перетворення — `pd.melt()`, а для обміну рядків і колонок місцями — `.T`.

::: {.callout-tip title="Підказка: коли обирати pivot_table замість pivot"}
Метод `.pivot()` не вміє агрегувати: якщо в таблиці є два рядки для однієї країни за той самий рік, він видасть `ValueError`. У такому разі викликайте `.pivot_table(..., aggfunc="mean")`.
:::

### 🧪 Експеримент: розгортання і згортання таблиці

Спробуйте замінити `.pivot()` на `.pivot_table()` або поміняти місцями `index` і `columns`:

```{pyodide}
#| autorun: true
#| edit: true
import pandas as pd

df_long = pd.DataFrame({
    "country": ["Україна", "Україна", "Україна", "Польща", "Польща", "Польща"],
    "year": [2022, 2023, 2024, 2022, 2023, 2024],
    "inflation": [20.2, 12.9, 6.5, 14.4, 11.4, 3.6],
})

# Довгий формат -> широкий формат (країни × роки)
df_wide = df_long.pivot(index="country", columns="year", values="inflation")
print("Широкий формат (pivot):")
print(df_wide)

# Транспонування (роки × країни)
print("\nТранспонована таблиця (.T):")
print(df_wide.T)

# Зворотне перетворення у довгий формат (melt)
df_back = pd.melt(
    df_wide.reset_index(),
    id_vars="country",
    var_name="year",
    value_name="inflation",
)
print("\nНазад у довгий формат (melt):")
print(df_back.head(4))
```

### 🧪 Експеримент: об'єднання двох таблиць із різних API

Функція `pd.merge()` з'єднує дві таблиці за спільними ключами, а `pd.concat()` доклеює таблиці з однаковими колонками одна під одною. Спробуйте змінити режим злиття в параметрі `how` на `"left"` або `"outer"`:

```{pyodide}
#| autorun: true
#| edit: true
import pandas as pd

df_inflation = pd.DataFrame({
    "country": ["Україна", "Польща", "Німеччина"],
    "year": [2024, 2024, 2024],
    "inflation": [6.5, 3.6, 2.2],
})

df_unemployment = pd.DataFrame({
    "country": ["Україна", "Польща", "Франція"],
    "year": [2024, 2024, 2024],
    "unemployment": [13.1, 2.9, 7.4],
})

merged = pd.merge(
    df_inflation,
    df_unemployment,
    on=["country", "year"],
    how="inner",
)
print(merged)
```

## 📊 Метрики, групування та статистика

| Задача | Код |
| :--- | :--- |
| Відсоткова зміна до попереднього рядка | `df["close"].pct_change() * 100` |
| Ковзне середнє та волатильність | `df["close"].rolling(7).mean()`, `.rolling(7).std()` |
| Категорія за умовою | `np.where(cond, "Так", "Ні")` або `.apply(func)` |
| Підсумки по групах | `df.groupby("country").agg(avg=("val", "mean"))` |
| Частки категорій у відсотках | `df["category"].value_counts(normalize=True) * 100` |
| Кореляція між колонками | `df["x"].corr(df["y"])` або `df[["x", "y"]].corr()` |

### 🧪 Експеримент: часові ряди, ковзне середнє та сигнали

Змініть розмір вікна у `.rolling()` або поріг у `np.where()` та перевірте результат:

```{pyodide}
#| autorun: true
#| edit: true
import numpy as np
import pandas as pd

df_stock = pd.DataFrame({
    "day": [1, 2, 3, 4, 5, 6],
    "close": [100.0, 104.0, 102.0, 108.0, 112.0, 110.0],
})

df_stock["return_pct"] = df_stock["close"].pct_change() * 100
df_stock["ma_3"] = df_stock["close"].rolling(window=3).mean()
df_stock["trend"] = np.where(df_stock["close"] > df_stock["ma_3"], "Вище MA", "Нижче або рівно")

print(df_stock.round(2))
```

### 🧪 Експеримент: групування та кореляція

Спробуйте додати власну метрику в `.agg()`, наприклад мінімум або медіану:

```{pyodide}
#| autorun: true
#| edit: true
import pandas as pd

df_macro = pd.DataFrame({
    "country": ["Україна", "Україна", "Польща", "Польща", "Німеччина", "Німеччина"],
    "inflation": [20.2, 6.5, 14.4, 3.6, 6.9, 2.2],
    "rate": [25.0, 13.5, 6.75, 5.75, 4.0, 3.25],
})

summary = (
    df_macro.groupby("country")
    .agg(
        count=("inflation", "count"),
        avg_inflation=("inflation", "mean"),
        max_rate=("rate", "max"),
    )
    .sort_values("avg_inflation", ascending=False)
    .round(2)
)

print("Підсумок по країнах:")
print(summary)

corr = df_macro["inflation"].corr(df_macro["rate"])
print(f"\nКореляція між інфляцією та ставкою: {corr:.3f}")
```

## ⚠️ Типові пастки

| Пастка | Причина | Як виправити |
| :--- | :--- | :--- |
| Таблиця не змінилася | Методи повертають нову копію | `df = df.dropna()` |
| Помилка при фільтрації | Використано `and` чи `or` без дужок | `df[(cond1) & (cond2)]` |
| Числа поводяться як текст | Колонка має тип `object` | `pd.to_numeric(col, errors="coerce")` |
| Попередження при зміні зрізу | Зміна відфільтрованої таблиці | Додати `.copy()` після фільтрації |
| Помилка `KeyError` по колонці | Зайві пробіли в назві колонки | `df.columns = df.columns.str.strip()` |
| Збій у `.pivot()` | Повторюється пара індекс–колонка | Замінити на `.pivot_table()` |
