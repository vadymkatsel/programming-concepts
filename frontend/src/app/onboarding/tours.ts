import type { UserRole } from '@/features/auth';
import type { TourDefinition } from '@/shared/tour';

export interface AppTourContext {
  role: UserRole | null;
  hasGroup: boolean;
  isArchived: boolean;
}

export const APP_TOURS: readonly TourDefinition<AppTourContext>[] = [
  {
    id: 'site_home',
    version: 1,
    label: 'ОГЛЯД ПЛАТФОРМИ',
    when: () => true,
    steps: [
      {
        id: 'home-courses',
        target: 'home.courses',
        title: 'Курси та код у браузері',
        body: 'Усі конспекти й практики відкриті без входу. Код у прикладах можна запускати прямо на сторінці, а будь-який модуль — зберегти у PDF.',
        placement: 'bottom',
        padding: 8,
      },
      {
        id: 'home-search',
        target: 'home.search',
        title: 'Швидкий пошук по курсах',
        body: 'Натисни Ctrl+K (або ⌘K) з будь-якої сторінки, щоб знайти потрібну тему, формулу чи приклад коду серед усіх відкритих матеріалів.',
        placement: 'bottom',
        padding: 6,
      },
      {
        id: 'home-rail',
        target: 'home.rail',
        title: 'Переходи між розділами',
        body: 'Звідси можна швидко повернутися на головну, відкрити останній курс або перейти до запису на захисти (після входу через @kse.org.ua).',
        placement: 'right',
        padding: 6,
      },
    ],
  },
  {
    id: 'student_defenses',
    version: 1,
    label: 'ЗАХИСТИ',
    when: (ctx) => ctx.role === 'student' && ctx.hasGroup && !ctx.isArchived,
    steps: [
      {
        id: 'student-tickets',
        target: 'defenses.student.tickets',
        title: 'Твої поточні записи',
        body: 'Тут видно твій номер у черзі та орієнтовний час захисту. Запис можна додати в календар або скасувати до початку пари — сусідні номери при цьому не зсунуться.',
        placement: 'bottom',
        padding: 8,
      },
      {
        id: 'student-sessions',
        target: 'defenses.student.sessions',
        title: 'Як записатися на захист',
        body: 'Обери відкриту сесію й познач потрібні роботи — кожна займає окреме місце. Ти бачиш лише кількість вільних слотів, а імена інших студентів приховані.',
        placement: 'right',
        padding: 8,
      },
      {
        id: 'student-progress',
        target: 'defenses.student.progress',
        title: 'Прогрес і оцінки',
        body: 'Тут зібрані всі роботи курсу з твоїми статусами та балами — зручно перевіряти, що вже зараховано, а що ще лишилося здати.',
        placement: 'left',
        padding: 8,
      },
      {
        id: 'student-guide-btn',
        target: 'defenses.student.guide-btn',
        title: 'Підказка завжди поруч',
        body: 'Якщо забудеш правила черги або захочеш переглянути огляд ще раз, натисни сюди.',
        placement: 'bottom',
        padding: 6,
      },
    ],
  },
  {
    id: 'teacher_defenses',
    version: 1,
    label: 'ЗАХИСТИ · ВИКЛАДАЧ',
    when: (ctx) => ctx.role === 'teacher' || ctx.role === 'superadmin',
    steps: [
      {
        id: 'teacher-create-btn',
        target: 'defenses.teacher.create-btn',
        title: 'Створити сесію захисту',
        body: 'Заплануй нову пару для обраних груп: задай час, кількість місць і ліміт робіт на студента. Можна спершу зберегти сесію як чернетку, а відкрити запис пізніше.',
        placement: 'bottom',
        padding: 6,
      },
      {
        id: 'teacher-sidebar',
        target: 'defenses.teacher.sidebar',
        title: 'Активні та минулі пари',
        body: 'Перемикайся між поточними сесіями й архівом закритих захистів — минулі пари легко відфільтрувати за датами, щоб знайти потрібні оцінки.',
        placement: 'right',
        padding: 4,
      },
      {
        id: 'teacher-queue',
        target: 'defenses.teacher.queue',
        title: 'Керування чергою на парі',
        body: 'Тут ти приймаєш захист: виставляй оцінку прямо в рядку (статус оновиться сам), залишай коротку нотатку, дописуй студентів вручну, міняй їх місцями або перенось запис на наступну пару.',
        placement: 'left',
        padding: 4,
      },
      {
        id: 'teacher-moodle',
        target: 'defenses.teacher.moodle',
        title: 'Робота з KSE Moodle',
        body: 'Коли підключено Moodle, прямо в таблиці можна відкрити здані роботи студентів і відправити всі виставлені оцінки одним кліком. Без підключення черга й оцінки працюють локально.',
        placement: 'bottom',
        padding: 6,
      },
    ],
  },
  {
    id: 'teacher_admin',
    version: 1,
    label: 'АДМІН-ПАНЕЛЬ',
    when: (ctx) => ctx.role === 'teacher' || ctx.role === 'superadmin',
    steps: [
      {
        id: 'admin-tabs',
        target: 'admin.tabs',
        title: 'Як підготувати семестр',
        body: 'Рухайся зліва направо: спершу створи потік і роботи, далі налаштуй або імпортуй групи, керуй акаунтами у «Користувачах», а в «Модулях» налаштовуй порядок і видимість тем курсу.',
        placement: 'bottom',
        padding: 6,
      },
      {
        id: 'admin-moodle',
        target: 'admin.moodle',
        title: 'Підключення KSE Moodle',
        body: 'Тут керується доступ до Moodle для всієї адмінки: токен можна ввести лише на поточну сесію або зберегти в профілі. Це відкриває автоімпорт студентів і синхронізацію робіт.',
        placement: 'bottom',
        padding: 6,
      },
      {
        id: 'admin-import',
        target: 'admin.import',
        title: 'Імпорт студентів у потік',
        body: 'Завантаж список студентів із Moodle або CSV-файлу з попереднім переглядом: нові групи створяться самі, викладачі відсіються, а студенти привʼяжуться до своїх груп при першому вході.',
        placement: 'bottom',
        padding: 6,
      },
      {
        id: 'admin-streams',
        target: 'admin.streams',
        title: 'Дії з потоком і завершення семестру',
        body: 'Олівець дозволяє змінити параметри й привʼязати курс Moodle. Архів коректно закриває семестр — студенти бачать історію оцінок без запису на нові пари. Кошик видаляє лише порожні або тестові потоки.',
        placement: 'top',
        padding: 6,
      },
    ],
  },
];
