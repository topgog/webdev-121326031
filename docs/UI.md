# UI checklist

<!-- Exercise 4 hands this in. Tick an item only when you have checked it, and replace
     the "how I checked" line with what you actually did. An unticked box is not a
     failure: it is a gap you then write into READINESS.md. A ticked box you cannot
     demonstrate at the defence is worse than an unticked one. -->

"Modern" is not a style. It is a short list of things a user notices when they are
missing: the screen tells you what is happening, you can get through it with a keyboard,
the text is readable, and nothing jumps around while it loads.

## Layout and typography

- [x] **One spacing scale and one type scale.** Sizes come from a small set of design tokens, not from numbers typed where they were needed.
  - how I checked: `grep -n "^\s*--" src/web/assets/styles.css` показа `--space-1` до `--space-7` (редове 3–9) и `--text-sm`, `--text-base`, `--text-lg`, `--text-xl` (редове 11–14); размерите в CSS идват от тях.
- [x] **Responsive at 380, 768 and 1280 pixels wide.** No horizontal scrollbar, no text running under another element.
  - how I checked: На живия сайт, `/bookings` и `/labs`, Chrome DevTools → режим за устройства (Ctrl+Shift+M), ширина 380, 768 и 1280 px (11.12.2026). Гледах на око за хоризонтален скрол, отрязан или застъпващ се текст и дали полетата и бутоните се ползват: всичко изглеждаше наред. Не съм мерил с инструмент.
- [x] **Nothing jumps while the page loads.** Images and cards reserve their space before their content arrives.
  - how I checked: Chrome Lighthouse → Performance на `/bookings` на живия сайт (11.12.2026): Cumulative Layout Shift = 0.

## The four states, on every screen

A screen that only handles "it worked" is a screen that lies to the user on the day it matters.

- [x] **Loading.** Something tells the user the app is working, within about 100 ms.
  - how I checked: На живия сайт, `/bookings`: Chrome DevTools → Network → Slow 4G, презаредих страницата. В първите секунди на мястото на списъка се виждаха сиви блокове, после дойдоха данните (11.12.2026). Времето до появата им не съм мерил.
- [x] **Empty.** The screen says what this list is for and what to do next, instead of showing nothing.
  - how I checked: На `/bookings` отмених единствената си резервация: излезе „Готово: резервацията е отменена…“, а под „Предстоящи резервации“ пишеше „Нямате предстоящи резервации“ с подсказката „Изберете станция, ден и блок в бланката по-горе и натиснете „Резервирай“.“ (11.12.2026, живият сайт).
- [x] **Error.** A sentence a person can read. Never a raw JSON body, never a stack trace, never just "Error".
  - how I checked: На `/bookings` в Chrome DevTools → Network → Offline, натиснах „Резервирай“: на екрана излезе „Грешка: няма връзка със сървъра. Проверете интернет връзката и опитайте отново.“ (11.12.2026, живият сайт).
- [x] **Success.** The user can see that what they did took effect, without reloading the page to find out.
  - how I checked: На `/bookings` направих нова резервация (PC-01, 16.12.2026, блок 3): излезе „Готово: резервирахте PC-01 (Тест устойчивост) за 2026-12-16, блок 3.“ и картата се появи в „Предстоящи резервации“ без презареждане на страницата (11.12.2026, живият сайт).

## Keyboard and accessibility

- [x] **The main flow works with the keyboard alone.** Sign in, do the core action, sign out, without touching the mouse.
  - how I checked: Само с клавиатура (Tab, стрелки, Enter): на `/bookings` избрах станция, ден и блок и резервирах, натиснах „Изход“, а на страницата за вход стигнах с Tab до „Вход с Google“ и влязох с Enter (11.12.2026, живият сайт).
- [x] **The focused element is visible.** A `:focus-visible` outline that is not switched off.
  - how I checked: Минах с Tab през всички бутони и полета на `/labs` (живият сайт) и около всеки фокусиран елемент се виждаше контур; Enter работеше на бутоните.
- [x] **Text contrast is at least 4.5:1.** Name the tool you measured with.
  - how I checked: Chrome Lighthouse → Accessibility на живия сайт, 11.12.2026: `/bookings` 100 и `/labs` 100, без забележки за контраст.
- [x] **Every input has a label** a screen reader reads, not just placeholder text.
  - how I checked: Chrome Lighthouse → Accessibility на `/bookings` и `/labs`: 100 и в двата случая, без забележки за липсващи етикети. На екрана всяко поле има видим етикет над себе си.
- [x] **The page has a correct `<title>` and `lang`.**
  - how I checked: Chrome Lighthouse → Accessibility на `/bookings` и `/labs`: 100 и в двата случая, без забележки за `title` и `lang`.
- [x] **Touch targets are at least 44 pixels.**
  - how I checked: В `src/web/assets/styles.css` `input` (ред 115), `.button` (ред 125) и `select` (ред 258) имат `min-height: var(--touch)`, а `--touch` е `2.75rem`, т.е. 44 px (`grep -n "var(--touch)"`). Не съм мерил височината в DevTools.

## The model feature

- [x] **It shows that it is thinking.** A model call is slow and a free service may have been asleep; a frozen button is the worst possible answer.
  - how I checked: На `/bookings` в живия сайт избрах ден, написах заявка, включих Network → Slow 4G и натиснах „Предложи“: бутонът стана „Търсене…“ и под него се появи сива карта, докато чаках отговора (11.12.2026). Тествано е с изключен модел (резервният път), не с реален отговор на доставчика.
- [x] **It shows when it failed,** and the rest of the screen still works.
  - how I checked: На 11.12.2026 около 21:02 зададох за малко фалшив `GEMINI_API_KEY` в Render, избрах ден, написах „тиха машина“ и натиснах „Предложи“ на `/bookings` на живия сайт. Картата показа „Резервен вариант: най-ранният свободен блок (моделът не е достъпен в момента)“, а страницата остана използваема. После изтрих ключа и пак видях „(моделът не е настроен)“. Причините „таймаут“ и „претоварване“ (429) не съм ги виждал на екран, само в кода (`bookings.js`, редове 243–247) и в тестовете.
- [x] **The user can tell the model's suggestion from a fact.** It is labelled as a suggestion, not presented as data the app knows.
  - how I checked: На живия сайт, `/bookings`, блок „Предложение“: резултатът е карта с лаборатория и станция, а под нея пише „Резервен вариант: най-ранният свободен блок (моделът не е настроен).“ и има бутон „Потвърди и резервирай“. Нищо не се резервира, докато не го натисна (11.12.2026). С включен модел текстът в кода е „Предложено от модела.“, но него не съм виждал на екрана.

## Decisions

- [x] **Dark mode, or a written decision not to have one.**
  - what I decided and why: Няма тъмен режим. Не е нужен за лабораторията (решение от 11.12.2026).

## Evidence

<!-- Screenshots of at least the four states of one screen, and of the model feature
     thinking and failing. A link to them is enough; they do not have to be in the repo. -->

Екран „Моите резервации“ (`/bookings`) на живия сайт, снимано на 11.12.2026.

- Зареждане (Slow 4G, презареждане): полето за станция показва „Зареждане…“, а на мястото на резервациите има две сиви карти.

  ![the loading state](ui/loading.png)

- Празно състояние (след отмяна на резервацията): „Нямате предстоящи резервации“ и указание какво да се направи.

  ![the empty state](ui/empty.png)

- Успех: зелено съобщение „Готово: резервирахте PC-01 (Тест устойчивост) за 2026-12-23, блок 1.“

  ![the success state](ui/success.png)

- Грешка (Network → Offline): червено съобщение „Грешка: няма връзка със сървъра. Проверете интернет връзката и опитайте отново.“ Формата остава попълнена.

  ![the error state](ui/error.png)

- Моделът: заявка „тиха машина“ при изключен модел дава карта с резервен вариант, обозначен като такъв („моделът не е настроен“), и бутон „Потвърди и резервирай“. Снимки на „Търсене…“ и на провалено извикване на модела няма.

  ![the model suggestion card](ui/model.png)
