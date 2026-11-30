const GIFS = ['gif/1.gif', 'gif/2.gif', 'gif/3.gif', 'gif/4.gif', 'gif/5.gif', 'gif/6.gif'];
const MAX_MISTAKES = 3;
const LONG_PRESS_MS = 600;   // сколько держать палец на клетке, чтобы стереть её
const MOVE_TOLERANCE = 10;   // на сколько px палец может «дрожать», не считаясь движением
const BASE = [1,2,3,4, 3,4,1,2, 2,1,4,3, 4,3,2,1]; // готовое решение, цифры потом перемешиваем

// какой скрипт запускать после загрузки каждого интерфейса
const screens = { menu: initMenu, game: initGame, settings: initSettings, collection: initCollection, win: initWin };
const screenCache = {};   // сюда складываем уже загруженные html-образцы интерфейсов

// состояние игры (не теряется при смене интерфейса)
let level = '1', difficulty = 'normal';
let solution = [], board = [], cells = [];
let selected = null, mistakes = 0, hintUsed = false, startStamp = 0;
let unlocked = Number(localStorage.getItem('unlocked')) || 0;
let winSeconds = 0, newGif = '';

const music = document.getElementById('music');
function $(id) { return document.getElementById(id); }   // доступ к элементу (метод get)

function vibrate(ms) { if (navigator.vibrate) navigator.vibrate(ms); }   // вибрация телефона (если есть)


/* =====================================================================
   PROMISE — вспомогательные функции
   Каждая из них создаёт объект Promise со своим смыслом:
   resolve — «всё получилось», reject — «что-то пошло не так».
   ===================================================================== */

// Promise-обёртка над setTimeout: выполнится через ms миллисекунд
function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Promise, который ОТКЛОНЯЕТСЯ (reject) по истечении времени.
// Нужен для Promise.race: кто первый — тот и победил
function timeout(ms) {
  return new Promise((resolve, reject) =>
    setTimeout(() => reject(new Error('Превышено время ожидания (' + ms + ' мс)')), ms));
}

// Загрузка картинки: resolve(img) — загрузилась, reject — файла нет
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Не загрузилась картинка ' + src));
    img.src = src;
  });
}

// Запрос html-образца интерфейса. fetch НЕ считает 404 ошибкой,
// поэтому сами выбрасываем ошибку — она превратится в reject
function fetchScreen(name) {
  return fetch('screens/' + name + '.html').then(r => {
    if (!r.ok) throw new Error('Файл screens/' + name + '.html не найден (' + r.status + ')');
    return r.text();
  });
}

// Promise.all: грузим ВСЕ интерфейсы параллельно и кладём в кэш.
// Когда все готовы — промис выполнен; если хоть один не загрузился — reject
function preloadScreens() {
  const names = [...Object.keys(screens), 'rules'];
  return Promise.all(names.map(name =>
    fetchScreen(name).then(html => { screenCache[name] = html; })
  ));
}

// Берём html из кэша (Promise.resolve — готовый промис),
// а если там нет — грузим с сервера. Promise.race: либо ответ, либо ошибка по таймеру
function getScreen(name) {
  if (screenCache[name]) return Promise.resolve(screenCache[name]);
  return Promise.race([fetchScreen(name), timeout(5000)]);
}


/* =====================================================================
   Генерация интерфейсов
   Берём html-образец, подключаем css, запускаем скрипт интерфейса
   ===================================================================== */
function loadScreen(name) {
  $('app').classList.add('loading');
  return getScreen(name)
    .then(html => {                                   // 1) получили html
      $('screenCss').href = 'css/' + name + '.css';
      $('app').innerHTML = html;
      screens[name]();
    })
    .catch(err => {                                   // 2) любая ошибка в цепочке выше
      $('app').textContent = 'Не удалось загрузить интерфейс: ' + err.message;
      console.error(err);
    })
    .finally(() => {                                  // 3) выполняется в любом случае
      $('app').classList.remove('loading');
    });
}

function toast(text) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = text;
  document.body.append(t);
  wait(1500).then(() => t.remove());
}

// Модальное окно, которое ВОЗВРАЩАЕТ Promise:
//  - кнопка «OK» (или клик по фону) -> resolve, игрок согласился / прочитал
//  - «Отмена» (в режиме подтверждения) -> reject, игрок отказался
//  - finally прячет окно при любом исходе
function showModal(html, askConfirm = false) {
  $('modalText').innerHTML = html;
  $('modal').classList.remove('hidden');
  $('modalCancel').classList.toggle('hidden', !askConfirm);

  const answer = new Promise((resolve, reject) => {
    $('modalOk').onclick = () => resolve('ok');
    $('modalCancel').onclick = () => reject(new Error('Игрок нажал «Отмена»'));
    $('modal').onclick = () => askConfirm ? reject(new Error('Игрок закрыл окно')) : resolve('ok');
    $('modalBox').onclick = e => e.stopPropagation();   // клик по самому окну его не закрывает
  });
  return answer.finally(() => $('modal').classList.add('hidden'));
}

// Кнопки «назад». В игре (needConfirm) сначала спрашиваем подтверждение через Promise
function bindBack(needConfirm = false) {
  for (const b of document.getElementsByClassName('back')) {
    b.onclick = () => {
      if (!needConfirm) { loadScreen('menu'); return; }
      showModal('<h2>Выйти в меню?</h2><p>Прогресс уровня будет потерян.</p>', true)
        .then(() => loadScreen('menu'))                  // resolve — выходим
        .catch(() => toast('Продолжаем игру 💖'));       // reject  — остаёмся
    };
  }
}


/* =====================================================================
   ПОЛЬЗОВАТЕЛЬСКИЕ СОБЫТИЯ — три шага: создание, вызов, обработка
   Три события: mistake (ошибка в клетке), levelcomplete (уровень пройден),
   gameover (слишком много ошибок)
   ===================================================================== */

// ---------- ШАГ 1. СОЗДАНИЕ события (new CustomEvent) ----------
// Здесь событие только СОЗДАЁТСЯ: имя, данные (detail) и всплытие (bubbles).
// Ничего не происходит, пока событие не вызвано.
function createMistakeEvent(count) {
  return new CustomEvent('mistake', { detail: { count }, bubbles: true });
}
function createLevelCompleteEvent(seconds) {
  return new CustomEvent('levelcomplete', { detail: { seconds }, bubbles: true });
}
function createGameOverEvent() {
  return new CustomEvent('gameover', { detail: { reason: 'mistakes' }, bubbles: true });
}

// ---------- ШАГ 2. ВЫЗОВ события (dispatchEvent) ----------
// Эти функции вызывает игровая логика, когда случилось что-то важное.
function fireMistake(cell, count) {
  cell.dispatchEvent(createMistakeEvent(count));   // событие «всплывёт» от клетки до document
}
function fireLevelComplete(seconds) {
  document.dispatchEvent(createLevelCompleteEvent(seconds));
}
function fireGameOver() {
  document.dispatchEvent(createGameOverEvent());
}

// ---------- ШАГ 3. ОБРАБОТКА события (addEventListener) ----------
// Обработчики вешаем ОДИН раз при старте (см. конец файла).
function onMistake(e) {
  const cell = e.target;                 // клетка, на которой вызвали событие
  const count = e.detail.count;          // данные, переданные при создании
  console.log(e.type, 'клетка №' + cell.getAttribute('data-index'), 'ошибок:', count, 'bubbles:', e.bubbles);

  cell.classList.add('wrong');
  $('mistakes').innerText = 'Ошибки: ' + count + '/' + MAX_MISTAKES;
  const heart = $('hearts').children[count - 1];           // дочерний элемент
  if (heart) {
    const broken = document.createElement('span');
    broken.textContent = '💔';
    heart.replaceWith(broken);
  }
  vibrate(200);
}

function onLevelComplete(e) {
  winSeconds = e.detail.seconds;
  if (unlocked < GIFS.length) {
    unlocked++;
    localStorage.setItem('unlocked', unlocked);
    newGif = GIFS[unlocked - 1];
  } else {
    newGif = '';
  }
  vibrate([100, 50, 100, 50, 200]);
  showModal('<h2>Зай, ты такая умная! 💖</h2>').then(() => loadScreen('win'));
}

function onGameOver() {
  showModal('<h2>Слишком много ошибок 😢</h2><p>Зай, не расстраивайся. Попробуй ещё раз!</p>')
    .then(() => loadScreen('menu'));
}

function setupGameEvents() {
  document.addEventListener('mistake', onMistake);
  document.addEventListener('levelcomplete', onLevelComplete);
  document.addEventListener('gameover', onGameOver);
}


/* =====================================================================
   1 Интерфейс. Старт игры
   ===================================================================== */
function initMenu() {
  const logo = document.createElement('div');
  logo.id = 'logo';
  logo.textContent = '💖';
  $('menu').prepend(logo);

  document.forms[0].level.value = level;     // доступ к форме по порядковому номеру

  $('btnPlay').onclick = e => {              // on*-свойство
    startStamp = e.timeStamp;
    level = document.forms[0].level.value;
    loadScreen('game');
  };
  $('btnSettings').onclick = () => loadScreen('settings');
  $('btnCollection').onclick = () => loadScreen('collection');
  $('btnRules').addEventListener('click', () => {
    getScreen('rules')
      .then(html => showModal(html))
      .catch(() => toast('Не удалось загрузить правила'));
  });
}

/* 3 Интерфейс. Настройки */
function initSettings() {
  const form = document.forms.settings; // по имени формы
  form.theme.value = document.body.className;// по имени поля
  form.difficulty.value = difficulty;
  form.volume.value = music.volume;
  $('btnMusic').innerText = music.paused ? 'Музыка: выкл' : 'Музыка: вкл';

  form.addEventListener('change', e => {
    document.body.className = form.theme.value;
    difficulty = form.difficulty.value;
    console.log(e.type, e.target.name, e.bubbles);
  });
  form.volume.oninput = e => { music.volume = Number(e.target.value); };

  $('btnMusic').onclick = () => {
    if (music.paused) {
      music.play()                                      // play() возвращает Promise
        .then(() => { $('btnMusic').innerText = 'Музыка: вкл'; })
        .catch(() => toast('Не удалось включить музыку (нет music.mp3?)'));
    } else {
      music.pause();
      $('btnMusic').innerText = 'Музыка: выкл';
    }
  };
  bindBack();
}
// событие аудио, не связанное напрямую с действием игрока (регистрируем один раз)
music.volume = 0.5;
music.addEventListener('volumechange', () => toast('Громкость: ' + Math.round(music.volume * 100) + '%'));


/* =====================================================================
   Генерация судоку
   ===================================================================== */
function canPlace(b, i, n) {
  const r = Math.floor(i / 4), c = i % 4;
  for (let k = 0; k < 16; k++) {
    const kr = Math.floor(k / 4), kc = k % 4;
    const sameBox = Math.floor(kr / 2) === Math.floor(r / 2) && Math.floor(kc / 2) === Math.floor(c / 2);
    if (b[k] === n && (kr === r || kc === c || sameBox)) return false;
  }
  return true;
}

// считаем решения (хватит дойти до 2), чтобы у головоломки было ровно одно решение
function countSolutions(b) {
  const i = b.indexOf(0);
  if (i === -1) return 1;
  let count = 0;
  for (let n = 1; n <= 4; n++) {
    if (canPlace(b, i, n)) {
      b[i] = n;
      count += countSolutions(b);
      b[i] = 0;
      if (count > 1) break;
    }
  }
  return count;
}

function newGame() {
  const digits = [1, 2, 3, 4].sort(() => Math.random() - 0.5);
  solution = BASE.map(n => digits[n - 1]);
  board = solution.slice();

  const toRemove = (level === '1' ? 6 : 8) + (difficulty === 'hard' ? 2 : 0);
  const order = [...Array(16).keys()].sort(() => Math.random() - 0.5);
  let removed = 0;
  for (const i of order) {
    if (removed >= toRemove) break;
    const old = board[i];
    board[i] = 0;
    if (countSolutions(board.slice()) === 1) removed++; else board[i] = old;
  }
  mistakes = 0; hintUsed = false; selected = null;
}


/* =====================================================================
   2 Интерфейс. Основной игровой
   ===================================================================== */
function initGame() {
  newGame();
  buildBoard();
  buildHearts();
  buildPalette();
  updatePalette();

  $('btnHint').onclick = hint;
  $('btnErase').onclick = erase;

  initBoardTouch();      // сенсорное управление полем
  initPaletteTouch();    // сенсорное перетаскивание цифр

  // палитра: клик мышью (делегирование) и начало перетаскивания мышью
  $('palette').addEventListener('click', e => {
    if (e.target.parentNode !== $('palette') || e.target.tagName !== 'BUTTON') return;
    putDigitInSelected(Number(e.target.getAttribute('data-n')));
  });
  $('palette').addEventListener('dragstart', e => {
    e.dataTransfer.setData('text/plain', e.target.getAttribute('data-n'));
  });
  bindBack(true);   // в игре выход в меню — с подтверждением
}

function buildBoard() {
  const field = $('board');
  while (field.firstChild) field.removeChild(field.firstChild);   // очистка поля
  cells = [];

  for (let i = 0; i < 16; i++) {
    const c = document.createElement('div');
    c.className = 'cell';
    c.tabIndex = 0;                                     // чтобы клетка могла получать фокус
    c.setAttribute('data-index', i);
    if (i % 4 === 1) c.classList.add('right-edge');
    if (Math.floor(i / 4) === 1) c.classList.add('bottom-edge');
    if (board[i] !== 0) { c.textContent = board[i]; c.setAttribute('data-fixed', '1'); }

    // мышь
    c.onclick = () => selectCell(c);
    c.onmouseover = () => c.classList.add('hover');
    c.onmouseout = () => c.classList.remove('hover');
    // (сенсорные события поля — в initBoardTouch)
    // фокус
    c.addEventListener('focus', e => e.target.classList.add('focused'));
    c.addEventListener('blur', e => e.target.classList.remove('focused'));
    // конец анимации
    c.addEventListener('animationend', e => e.target.classList.remove(e.animationName === 'shake' ? 'wrong' : 'pop'));
    // drag&drop мышью
    c.addEventListener('dragover', e => e.preventDefault());
    c.addEventListener('drop', e => {
      e.preventDefault();
      const n = Number(e.dataTransfer.getData('text/plain'));
      selectCell(c);
      placeNumber(Number(c.getAttributeNode('data-index').value), n);
    });

    field.appendChild(c);
    cells.push(c);
  }
}

function buildHearts() {
  for (let i = 0; i < MAX_MISTAKES; i++) {
    const h = document.createElement('span');
    h.textContent = '❤️';
    $('hearts').append(h);
  }
}

function buildPalette() {
  const p = $('palette');
  for (let n = 1; n <= 4; n++) {
    const b = document.createElement('button');
    b.textContent = n;
    b.draggable = true;
    b.setAttribute('data-n', n);
    p.appendChild(b);
  }
  const label = document.createElement('span');
  label.textContent = 'Цифры: ';
  p.insertBefore(label, p.firstChild);
}


/* =====================================================================
   СЕНСОРНЫЕ СОБЫТИЯ (телефон / планшет)
   touchstart, touchmove, touchend, touchcancel
   Жесты:
     • касание клетки            — выбрать клетку
     • долгое касание (0,6 с)    — стереть клетку (+ вибрация)
     • касание двумя пальцами    — подсказка
     • касание цифры внизу       — поставить цифру в выбранную клетку
     • перетаскивание цифры      — «поднять» цифру пальцем и опустить на клетку
   ===================================================================== */

// Поле: выбор клетки, долгое нажатие, два пальца
function initBoardTouch() {
  const field = $('board');
  let pressTimer = null;
  let startX = 0, startY = 0;

  field.addEventListener('touchstart', e => {
    e.preventDefault();               // убираем «эхо» мыши (click, mouseover) после касания
    clearTimeout(pressTimer);
    console.log(e.type, 'пальцев на экране:', e.touches.length, ', на поле:', e.targetTouches.length);

    if (e.touches.length === 2) {     // два пальца — подсказка
      hint();
      return;
    }
    const cell = e.target.closest('.cell');
    if (!cell) return;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    selectCell(cell);
    pressTimer = setTimeout(() => {   // палец не отпущен — долгое нажатие
      erase();
      vibrate(40);
    }, LONG_PRESS_MS);
  }, { passive: false });             // passive:false — иначе preventDefault не сработает

  field.addEventListener('touchmove', e => {
    const t = e.touches[0];           // если палец реально поехал — это не долгое нажатие
    if (Math.hypot(t.clientX - startX, t.clientY - startY) > MOVE_TOLERANCE) clearTimeout(pressTimer);
  }, { passive: true });
  field.addEventListener('touchend', () => clearTimeout(pressTimer));
  field.addEventListener('touchcancel', () => clearTimeout(pressTimer));   // касание прервала система
}

// Палитра: касание = поставить цифру, перетаскивание = опустить цифру на клетку
function initPaletteTouch() {
  const palette = $('palette');
  let touchId = null;                 // идентификатор «нашего» пальца (на случай нескольких)
  let dragging = false;
  let digit = 0, startX = 0, startY = 0;
  let ghost = null, lastCell = null;

  function findTouch(list) {          // ищем в списке касаний именно наш палец
    return Array.from(list).find(t => t.identifier === touchId);
  }
  function cellUnder(x, y) {          // какая клетка под пальцем
    const el = document.elementFromPoint(x, y);
    return el ? el.closest('.cell') : null;
  }
  function endTouch() {
    if (ghost) ghost.remove();
    if (lastCell) lastCell.classList.remove('hover');
    ghost = null; lastCell = null; touchId = null; dragging = false;
  }

  palette.addEventListener('touchstart', e => {
    const btn = e.target.closest('button');
    if (!btn || touchId !== null) return;
    e.preventDefault();               // не даём браузеру начать свой drag&drop / click
    const t = e.changedTouches[0];
    touchId = t.identifier;
    digit = Number(btn.getAttribute('data-n'));
    startX = t.clientX;
    startY = t.clientY;
  }, { passive: false });

  palette.addEventListener('touchmove', e => {
    const t = findTouch(e.changedTouches);
    if (!t) return;
    e.preventDefault();               // страница не прокручивается, пока тянем цифру
    if (!dragging && Math.hypot(t.clientX - startX, t.clientY - startY) > MOVE_TOLERANCE) {
      dragging = true;                // палец сдвинулся — это перетаскивание, а не касание
      ghost = document.createElement('div');
      ghost.className = 'ghost';
      ghost.textContent = digit;
      document.body.append(ghost);
    }
    if (dragging) {
      ghost.style.left = t.clientX + 'px';
      ghost.style.top = t.clientY + 'px';
      const cell = cellUnder(t.clientX, t.clientY);   // подсвечиваем клетку под пальцем
      if (cell !== lastCell) {
        if (lastCell) lastCell.classList.remove('hover');
        if (cell) cell.classList.add('hover');
        lastCell = cell;
      }
    }
  }, { passive: false });

  palette.addEventListener('touchend', e => {
    const t = findTouch(e.changedTouches);
    if (!t) return;
    if (dragging) {                   // отпустили палец над клеткой — «уронили» цифру
      const cell = cellUnder(t.clientX, t.clientY);
      if (cell) { selectCell(cell); placeNumber(idx(cell), digit); }
    } else {                          // не двигали — обычное касание
      putDigitInSelected(digit);
    }
    endTouch();
  });
  palette.addEventListener('touchcancel', endTouch);
}


/* =====================================================================
   Игровая логика
   ===================================================================== */
function idx(cell) { return Number(cell.getAttribute('data-index')); }

function selectCell(cell) {
  if (selected) selected.classList.remove('selected');
  selected = cell;
  cell.classList.add('selected');
  cell.focus();
  highlightSame();
}

// поставить цифру в выбранную клетку (общая функция для мыши и пальца)
function putDigitInSelected(n) {
  if (!selected) { toast('Сначала выбери клетку'); return; }
  placeNumber(idx(selected), n);
}

// подсветка всех клеток с такой же цифрой
function highlightSame() {
  const value = selected ? selected.textContent : '';
  for (const c of cells) c.classList.toggle('same', value !== '' && c.textContent === value);
}

// если цифра стоит 4 раза — убираем её из выбора
function updatePalette() {
  for (const b of $('palette').querySelectorAll('button')) { // метод query
    const n = Number(b.getAttribute('data-n'));
    const count = board.filter(v => v === n).length;
    b.style.display = count === 4 ? 'none' : '';
  }
}

function placeNumber(i, n) {
  if (board[i] === n) return;
  if (solution[i] !== n) { mistake(cells[i]); return; }
  board[i] = n;
  cells[i].textContent = n;
  cells[i].classList.add('pop');
  updatePalette();
  highlightSame();
  if (board.every((v, k) => v === solution[k])) {
    const seconds = Math.round((performance.now() - startStamp) / 1000);
    fireLevelComplete(seconds);                 // ШАГ 2: вызов события «уровень пройден»
  }
}

function mistake(cell) {
  mistakes++;
  fireMistake(cell, mistakes);                  // ШАГ 2: вызов события «ошибка»
  if (mistakes >= MAX_MISTAKES) fireGameOver(); // ШАГ 2: вызов события «игра окончена»
}

function erase() {
  if (!selected) { toast('Сначала выбери клетку'); return; }
  board[idx(selected)] = 0; // стираем любую клетку, даже начальную
  selected.textContent = '';
  if (selected.hasAttribute('data-fixed')) selected.removeAttribute('data-fixed');
  updatePalette();
  highlightSame();
}

function hint() {
  if (hintUsed) { toast('Подсказка уже использована'); return; }
  const empty = [];
  board.forEach((v, i) => { if (v === 0) empty.push(i); });
  if (empty.length === 0) return;
  const i = empty[Math.floor(Math.random() * empty.length)];
  hintUsed = true;
  selectCell(cells[i]);
  placeNumber(i, solution[i]);
}

// клавиатура
document.addEventListener('keydown', e => {
  console.log(e.type, e.key, e.code, e.bubbles);
  if (!$('board') || !$('modal').classList.contains('hidden') || !selected) return;
  if (e.key >= '1' && e.key <= '4') placeNumber(idx(selected), Number(e.key));
  else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); erase(); }
  else if (e.key === 'ArrowRight' && selected.nextSibling) { e.preventDefault(); selectCell(selected.nextSibling); }
  else if (e.key === 'ArrowLeft' && selected.previousSibling) { e.preventDefault(); selectCell(selected.previousSibling); }
});


/* =====================================================================
   4 Интерфейс. Завершение уровня
   ===================================================================== */
function initWin() {
  $('winTime').innerText = 'Время: ' + winSeconds + ' сек.';
  if (newGif) {
    // Promise: картинка либо загрузилась (then), либо нет (catch)
    loadImage(newGif)
      .then(img => {
        img.alt = 'новая gif';
        $('winGif').appendChild(img);
        $('winTime').after(document.createTextNode('Новая гифка в твоей коллекции!'));
      })
      .catch(err => {
        console.warn(err.message);
        $('winGif').textContent = '🎁 Гифка добавлена, но файл не найден';
      });
  }
  if (level === '2') $('btnNext').innerText = 'Сыграть ещё';
  $('btnNext').onclick = e => {                         // переход на следующий уровень
    level = '2';
    startStamp = e.timeStamp;
    loadScreen('game');
  };
  $('btnToCollection').onclick = () => loadScreen('collection');
  bindBack();
}

/* 5 Интерфейс. Коллекция */
function initCollection() {
  const counter = document.createElement('p');
  const tip = document.createElement('p');
  counter.textContent = 'Открыто: ' + unlocked + ' из ' + GIFS.length;
  tip.textContent = 'Проходи уровни, чтобы открывать новые гифки!';
  $('gifs').before(counter);
  $('gifs').after(tip);

  const slots = [];
  for (let i = 0; i < GIFS.length; i++) {
    const slot = document.createElement('div');
    slot.className = 'slot';
    slot.style.animationDelay = i * 0.15 + 's'; // слоты появляются по очереди
    const lock = document.createElement('span');
    lock.textContent = '🔒';
    slot.appendChild(lock);
    $('gifs').appendChild(slot);
    slots.push(slot);
  }

  // Promise.allSettled: грузим все открытые гифки параллельно и ждём КАЖДУЮ,
  // даже если какая-то не загрузилась (в отличие от Promise.all)
  Promise.allSettled(GIFS.slice(0, unlocked).map(src => loadImage(src)))
    .then(results => {
      results.forEach((res, i) => {
        if (res.status === 'fulfilled') {
          res.value.alt = 'gif ' + (i + 1);
          slots[i].replaceChild(res.value, slots[i].firstChild); // замок заменяем на gif
        } else {
          slots[i].firstChild.textContent = '❌';
          console.warn(res.reason.message);
        }
      });
    });
  bindBack();
}


/* =====================================================================
   Старт
   ===================================================================== */
setupGameEvents();   // ШАГ 3: подключаем обработчики пользовательских событий

preloadScreens()                                       // Promise.all: грузим все интерфейсы
  .catch(err => console.warn('Предзагрузка не удалась:', err.message))
  .then(() => loadScreen('menu'));                     // в любом случае показываем меню
