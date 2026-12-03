const GIFS = ['gif/1.gif', 'gif/2.gif', 'gif/3.gif', 'gif/4.gif', 'gif/5.gif', 'gif/6.gif'];
const MAX_MISTAKES = 3;
const BASE = [1,2,3,4, 3,4,1,2, 2,1,4,3, 4,3,2,1]; // готовое решение, цифры потом перемешиваем

// какой скрипт запускать после загрузки каждого интерфейса
const screens = { menu: initMenu, game: initGame, settings: initSettings, collection: initCollection, win: initWin };

// состояние игры (не теряется при смене интерфейса)
let level = '1', difficulty = 'normal';
let solution = [], board = [], cells = [];
let selected = null, mistakes = 0, hintUsed = false, startStamp = 0;
let unlocked = Number(localStorage.getItem('unlocked')) || 0;
let winSeconds = 0, newGif = '';

const music = document.getElementById('music');
function $(id) { return document.getElementById(id); }//метод get


// ========== [НОВОЕ] PROMISE: три маленьких помощника ==========
// пауза: промис выполнится (resolve) через ms миллисекунд
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// промис, который ОТКЛОНЯЕТСЯ (reject) через ms миллисекунд — соперник для Promise.race
const timeout = ms => new Promise((resolve, reject) => setTimeout(() => reject(new Error('сервер не отвечает')), ms));

// загрузка картинки: resolve(img) — загрузилась, reject — файла нет
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('нет файла ' + src));
    img.src = src;
  });
}


// ========== [НОВОЕ] ПОЛЬЗОВАТЕЛЬСКИЕ СОБЫТИЯ: 3 шага ==========
// ШАГ 1. СОЗДАНИЕ — только создаём объект события (имя + данные в detail)
const createLevelComplete = seconds => new CustomEvent('levelcomplete', { detail: { seconds } });
const createGameOver = () => new CustomEvent('gameover');

// ШАГ 2. ВЫЗОВ — запускаем событие (dispatchEvent); вызываются из игровой логики
const fireLevelComplete = seconds => document.dispatchEvent(createLevelComplete(seconds));
const fireGameOver = () => document.dispatchEvent(createGameOver());

// ШАГ 3. ОБРАБОТКА — подписываемся на события (addEventListener)
document.addEventListener('levelcomplete', e => {
  winSeconds = e.detail.seconds;
  if (unlocked < GIFS.length) {
    unlocked++;
    localStorage.setItem('unlocked', unlocked);
    newGif = GIFS[unlocked - 1];
  } else {
    newGif = '';
  }
  showModal('<h2>Зай, ты такая умная! 💖</h2>').then(() => loadScreen('win'));
});
document.addEventListener('gameover', () => {
  showModal('<h2>Слишком много ошибок 😢</h2><p>Зай, не расстраивайся. Попробуй ещё раз!</p>').then(() => loadScreen('menu'));
});


//  Генерация интерфейсов п
// Берём html-образец из screens, подключаем css из css, запускаем скрипт интерфейса
function loadScreen(name) {
  return Promise.race([fetch('screens/' + name + '.html'), timeout(5000)])   // [ИЗМЕНЕНО] кто быстрее: ответ или таймер
    .then(r => { if (!r.ok) throw new Error('нет файла ' + name + '.html'); return r.text(); })   // [ИЗМЕНЕНО] 404 тоже ошибка
    .then(html => {
      $('screenCss').href = 'css/' + name + '.css';
      $('app').innerHTML = html;
      screens[name]();
    })
    .catch(err => {
      $('app').textContent = 'Не удалось загрузить интерфейс: ' + err.message;   // [ИЗМЕНЕНО] показываем причину
      console.error(err);
    });
}

function toast(text) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = text;
  document.body.append(t);
  wait(1500).then(() => t.remove());   // [ИЗМЕНЕНО] было setTimeout
}

// [ИЗМЕНЕНО] Окно через Promise: OK -> resolve, «Отмена» -> reject, finally прячет окно в любом случае
function showModal(html, askConfirm = false) {
  $('modalText').innerHTML = html;
  $('modal').classList.remove('hidden');
  $('modalCancel').classList.toggle('hidden', !askConfirm);   // кнопка «Отмена» только в режиме вопроса
  return new Promise((resolve, reject) => {
    $('modalOk').onclick = () => resolve();
    $('modalCancel').onclick = () => reject(new Error('отмена'));
    $('modal').onclick = () => askConfirm ? reject(new Error('отмена')) : resolve();   // клик по фону
    $('modalBox').onclick = e => e.stopPropagation();                                  // а по самому окну — нет
  }).finally(() => $('modal').classList.add('hidden'));
}

// [ИЗМЕНЕНО] в игре выход в меню — с вопросом (resolve — выходим, reject — остаёмся)
function bindBack(needConfirm = false) {
  for (const b of document.getElementsByClassName('back')) b.onclick = () => {
    if (!needConfirm) { loadScreen('menu'); return; }
    showModal('<h2>Выйти в меню?</h2><p>Прогресс уровня будет потерян.</p>', true)
      .then(() => loadScreen('menu'))
      .catch(() => toast('Продолжаем игру 💖'));
  };
}

//  1 Интерфейс. старт игры
function initMenu() {
  const logo = document.createElement('div');
  logo.id = 'logo';
  logo.textContent = '💖';
  $('menu').prepend(logo);

  document.forms[0].level.value = level;     // доступ к форме по порядковому номеру

  $('btnPlay').onclick = e => {    // on*-свойство
    startStamp = e.timeStamp;
    level = document.forms[0].level.value;
    loadScreen('game');
  };
  $('btnSettings').onclick = () => loadScreen('settings');
  $('btnCollection').onclick = () => loadScreen('collection');
  $('btnRules').addEventListener('click', () => {
    fetch('screens/rules.html').then(r => r.text()).then(showModal);
  });
}

// 3 Интерфейс. настройки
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

// Генерация судоку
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

// 2 Интерфейс  основной игровой
function initGame() {
  newGame();
  buildBoard();
  buildHearts();
  buildPalette();
  updatePalette();

  $('btnHint').onclick = hint;
  $('btnErase').onclick = erase;

  // палитра: клик (делегирование) и начало перетаскивания
  $('palette').addEventListener('click', e => {
    if (e.target.parentNode !== $('palette') || e.target.tagName !== 'BUTTON') return;
    if (!selected) { toast('Сначала выбери клетку'); return; }
    placeNumber(idx(selected), Number(e.target.getAttribute('data-n')));
  });
  $('palette').addEventListener('dragstart', e => {
    e.dataTransfer.setData('text/plain', e.target.getAttribute('data-n'));
  });
  initPaletteTouch();   // [НОВОЕ] то же перетаскивание, но пальцем
  bindBack(true);       // [ИЗМЕНЕНО] true — спрашивать подтверждение выхода
}

// [НОВОЕ] СЕНСОРНЫЕ СОБЫТИЯ: перетаскивание цифры пальцем (touchstart -> touchmove -> touchend)
function initPaletteTouch() {
  const p = $('palette');
  let digit = 0, ghost = null;   // ghost — кружок с цифрой, который едет за пальцем
  const moveGhost = t => { ghost.style.left = t.clientX + 'px'; ghost.style.top = t.clientY + 'px'; };

  p.addEventListener('touchstart', e => {
    const b = e.target.closest('button');
    if (!b) return;
    e.preventDefault();                          // чтобы браузер не прислал «эхо» мыши (click)
    digit = Number(b.getAttribute('data-n'));
    ghost = document.createElement('div');
    ghost.className = 'ghost';
    ghost.textContent = digit;
    document.body.append(ghost);
    moveGhost(e.touches[0]);
  }, { passive: false });                        // passive:false — иначе preventDefault не работает

  p.addEventListener('touchmove', e => {
    e.preventDefault();                          // страница не прокручивается, пока тащим цифру
    if (ghost) moveGhost(e.touches[0]);
  }, { passive: false });

  p.addEventListener('touchend', e => {
    if (!ghost) return;
    const t = e.changedTouches[0];
    const el = document.elementFromPoint(t.clientX, t.clientY);   // что под пальцем
    ghost.remove(); ghost = null;
    const cell = el && el.closest('.cell');
    if (cell) selectCell(cell);                  // опустили на клетку
    else if (el !== e.target) return;            // отпустили мимо — отмена (el === e.target — это обычное касание цифры)
    if (!selected) { toast('Сначала выбери клетку'); return; }
    placeNumber(idx(selected), digit);
  });
  p.addEventListener('touchcancel', () => { if (ghost) ghost.remove(); ghost = null; });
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
    // сенсорные  [ИЗМЕНЕНО] было passive:true; теперь preventDefault убирает «эхо» мыши
    c.addEventListener('touchstart', e => { e.preventDefault(); selectCell(c); console.log('touch, пальцев:', e.touches.length); }, { passive: false });
    // фокус
    c.addEventListener('focus', e => e.target.classList.add('focused'));
    c.addEventListener('blur', e => e.target.classList.remove('focused'));
    // конец анимации
    c.addEventListener('animationend', e => e.target.classList.remove(e.animationName === 'shake' ? 'wrong' : 'pop'));
    // drag&drop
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

//  Игровая логика
function idx(cell) { return Number(cell.getAttribute('data-index')); }

function selectCell(cell) {
  if (selected) selected.classList.remove('selected');
  selected = cell;
  cell.classList.add('selected');
  cell.focus();
  highlightSame();
}

// подсветка всех клеток с такой же цифрой
function highlightSame() {
  const value = selected ? selected.textContent : '';
  for (const c of cells) c.classList.toggle('same', value !== '' && c.textContent === value);
}

// если цифра стоит 4 раза — убираем её из выбора
function updatePalette() {
  for (const b of $('palette').querySelectorAll('button')) { //метод query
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
    fireLevelComplete(seconds);   // [ИЗМЕНЕНО] ШАГ 2: вызов события (раньше создание и вызов были в одной строке)
  }
}

function mistake(cell) {
  mistakes++;
  cell.classList.add('wrong');
  $('mistakes').innerText = 'Ошибки: ' + mistakes + '/' + MAX_MISTAKES;
  const heart = $('hearts').children[mistakes - 1];// дочерний элемент
  if (heart) {
    const broken = document.createElement('span');
    broken.textContent = '💔';
    heart.replaceWith(broken);
  }
  if (mistakes >= MAX_MISTAKES) fireGameOver();   // [ИЗМЕНЕНО] ШАГ 2: вызов события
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

//  4 Интерфейс завершение уровня
function initWin() {
  $('winTime').innerText = 'Время: ' + winSeconds + ' сек.';
  if (newGif) {
    loadImage(newGif)                                   // [ИЗМЕНЕНО] картинка через Promise: then — загрузилась, catch — нет
      .then(img => {
        img.alt = 'новая gif';
        $('winGif').appendChild(img);
        $('winTime').after(document.createTextNode('Новая гифка в твоей коллекции!'));
      })
      .catch(() => { $('winGif').textContent = '🎁 Файл гифки не найден'; });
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

// 5 Интерфейс коллекция
function initCollection() {
  const counter = document.createElement('p');
  const tip = document.createElement('p');
  counter.textContent = 'Открыто: ' + unlocked + ' из ' + GIFS.length;
  tip.textContent = 'Проходи уровни, чтобы открывать новые гифки!';
  $('gifs').before(counter);
  $('gifs').after(tip);

  const slots = [];   // [НОВОЕ]
  for (let i = 0; i < GIFS.length; i++) {
    const slot = document.createElement('div');
    slot.className = 'slot';
    slot.style.animationDelay = i * 0.15 + 's'; // слоты появляются по очереди
    const lock = document.createElement('span');
    lock.textContent = '🔒';
    slot.appendChild(lock);
    $('gifs').appendChild(slot);
    slots.push(slot);   // [НОВОЕ]
  }

  // [ИЗМЕНЕНО] Promise.allSettled: грузим все открытые гифки сразу и ждём КАЖДУЮ, даже если какая-то не найдена
  Promise.allSettled(GIFS.slice(0, unlocked).map(src => loadImage(src))).then(results => {
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') slots[i].replaceChild(r.value, slots[i].firstChild); // замок заменяем на gif
      else slots[i].firstChild.textContent = '❌';
    });
  });
  bindBack();
}

// Старт
loadScreen('menu');
