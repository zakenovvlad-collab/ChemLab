const tg = window.Telegram?.WebApp;
if (tg) {
    tg.ready();
    tg.expand();
}

// --- Цвета по категориям ---
const CATEGORY_COLORS = {
    alkali: '#f1c40f',
    alkaline: '#e67e22',
    transition: '#95a5a6',
    'post-transition': '#bdc3c7',
    metalloid: '#1abc9c',
    nonmetal: '#3498db',
    halogen: '#9b59b6',
    noble: '#8e44ad',
    acid: '#e74c3c',
    base: '#9b59b6',
    oxide: '#e67e22',
    gas: '#5dade2',
    salt: '#aab7b8',
    organic: '#27ae60',
    water: '#2980b9',
    other: '#7f8c8d',
};

const CATEGORY_RU = {
    alkali: 'Щелочной металл',
    alkaline: 'Щёлочноземельный',
    transition: 'Переходный металл',
    'post-transition': 'Постпереходный',
    metalloid: 'Металлоид',
    nonmetal: 'Неметалл',
    halogen: 'Галоген',
    noble: 'Инертный газ',
    acid: 'Кислота',
    base: 'Основание',
    oxide: 'Оксид',
    gas: 'Газ',
    salt: 'Соль',
    organic: 'Органика',
    water: 'Вода / растворитель',
    other: 'Вещество',
};

// --- Состояние ---
let database = {};      // key -> { sym, name, color, type, desc, reacts[] }
let reactionsMap = {};  // "A+B" (sorted) -> reaction object
let flask = [];         // keys of up to 2 reagents
let currentKey = null;
let allKeys = [];

// --- DOM ---
const liquidSvg = document.getElementById('liquid-svg');
const bubblesSvg = document.getElementById('bubbles-svg');
const titleEl = document.getElementById('reaction-title');
const descEl = document.getElementById('reaction-desc');
const gridEl = document.getElementById('elements-grid');
const labelsEl = document.getElementById('flask-labels');
const searchInput = document.getElementById('search-input');

// Геометрия SVG: дно тела y=248, верх тела ~y=95, высота тела ~153
const LIQUID_BOTTOM = 248;
const LIQUID_MAX_H = 140; // сколько px вверх от дна при полной заливке

// --- Утилиты ---
function haptic(type = 'light') {
    try { tg?.HapticFeedback?.impactOccurred(type); } catch (_) {}
}

function reactionKey(a, b) {
    return [a, b].sort().join('+');
}

function prettySym(s) {
    if (!s) return s;
    // H2O -> H₂O, CO2 -> CO₂, etc.
    return String(s)
        .replace(/(\d+)/g, (_, n) =>
            n.split('').map(d => '₀₁₂₃₄₅₆₇₈₉'[+d]).join('')
        );
}

// --- Загрузка данных ---
async function loadData() {
    try {
        const [els, mols, reacts] = await Promise.all([
            fetch('elements.json').then(r => r.json()),
            fetch('molecules.json').then(r => r.json()),
            fetch('reactions.json').then(r => r.json()),
        ]);

        // Элементы
        for (const e of els) {
            const key = e.symbol;
            database[key] = {
                key,
                sym: prettySym(e.symbol),
                name: e.name,
                color: CATEGORY_COLORS[e.category] || CATEGORY_COLORS.other,
                type: CATEGORY_RU[e.category] || e.category,
                category: e.category,
                desc: e.desc || `${e.name} — химический элемент.`,
                reacts: [],
                source: 'element',
            };
        }

        // Молекулы / соединения
        for (const m of mols) {
            const key = m.symbol;
            if (database[key]) continue; // элемент приоритетнее
            database[key] = {
                key,
                sym: m.formula || prettySym(m.symbol),
                name: m.name,
                color: CATEGORY_COLORS[m.category] || CATEGORY_COLORS.other,
                type: CATEGORY_RU[m.category] || m.category || 'Вещество',
                category: m.category || 'other',
                desc: m.desc || `${m.name} (${m.formula || m.symbol}).`,
                reacts: [],
                source: 'molecule',
                emoji: m.emoji || '',
            };
        }

        // Реакции
        for (const r of reacts) {
            if (!r.reactants || r.reactants.length !== 2) continue;
            const [a, b] = r.reactants;
            const k = reactionKey(a, b);
            // если уже есть — оставляем первую
            if (!reactionsMap[k]) {
                reactionsMap[k] = {
                    title: r.name || 'Реакция',
                    desc: r.desc || r.effect || r.equation || '',
                    equation: r.equation || '',
                    effect: r.effect || '',
                    emoji: r.emoji || '⚗️',
                    color: pickReactionColor(a, b),
                    bubbles: /газ|всп|бур|кип|выдел|плам|взр/i.test(
                        (r.effect || '') + (r.desc || '') + (r.name || '')
                    ),
                    reactants: [a, b],
                };
            }
            // связи «с чем реагирует»
            if (database[a] && !database[a].reacts.includes(b)) database[a].reacts.push(b);
            if (database[b] && !database[b].reacts.includes(a)) database[b].reacts.push(a);
        }

        // Все элементы и все молекулы из JSON
        allKeys = Object.keys(database)
            .sort((a, b) => {
                const da = database[a], db = database[b];
                if (da.source !== db.source) return da.source === 'element' ? -1 : 1;
                return da.name.localeCompare(db.name, 'ru');
            });

        renderGrid(allKeys);
        console.log(`Загружено: ${Object.keys(database).length} веществ, ${Object.keys(reactionsMap).length} реакций, в сетке ${allKeys.length}`);
    } catch (err) {
        console.error(err);
        const tip = location.protocol === 'file:'
            ? 'Не открывай index.html двойным кликом.<br>Запусти: <b>python serve.py</b><br>и зайди на http://localhost:8000'
            : err.message;
        if (gridEl) gridEl.innerHTML = `<div class="loading">Не удалось загрузить данные.<br>${tip}</div>`;
        if (titleEl) titleEl.textContent = 'Ошибка загрузки';
        if (descEl) descEl.textContent = location.protocol === 'file:'
            ? 'Нужен локальный сервер (python serve.py)'
            : String(err.message || err);
    }
}

function pickReactionColor(a, b) {
    const ca = database[a]?.color;
    const cb = database[b]?.color;
    return ca || cb || '#2ecc71';
}

// --- Навигация ---
function switchView(viewId) {
    haptic('light');
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active-view'));
    document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));

    document.getElementById(`view-${viewId}`).classList.add('active-view');
    const navId = viewId === 'info' ? 'elements' : viewId;
    document.getElementById(`nav-${navId}`)?.classList.add('active');
}

// --- Сетка ---
function renderGrid(keys) {
    gridEl.innerHTML = '';
    if (!keys.length) {
        gridEl.innerHTML = '<div class="loading">Ничего не найдено</div>';
        return;
    }
    for (const key of keys) {
        const data = database[key];
        if (!data) continue;
        const card = document.createElement('div');
        card.className = 'chem-card';
        card.style.setProperty('--color', data.color);
        card.innerHTML = `
            <div class="sym">${data.sym}</div>
            <div class="name">${data.name}</div>
            <div class="cat">${data.type}</div>
        `;
        card.onclick = () => {
            haptic('light');
            openInfo(key);
        };
        gridEl.appendChild(card);
    }
}

// --- Инфо ---
function openInfo(key) {
    currentKey = key;
    const data = database[key];
    if (!data) return;

    const symEl = document.getElementById('info-symbol');
    symEl.textContent = data.sym;
    symEl.style.color = data.color;
    symEl.style.borderColor = data.color;

    document.getElementById('info-name').textContent = data.name;
    document.getElementById('info-type').textContent = data.type;
    document.getElementById('info-desc').textContent = data.desc;

    const tags = document.getElementById('info-reacts');
    const empty = document.getElementById('info-reacts-empty');
    tags.innerHTML = '';

    const list = (data.reacts || []).filter(k => database[k]);
    if (!list.length) {
        if (empty) empty.style.display = 'block';
    } else {
        if (empty) empty.style.display = 'none';
        list.forEach(rk => {
            const d = database[rk];
            const tag = document.createElement('span');
            tag.className = 'tag';
            tag.textContent = d.sym || rk;
            tag.title = d.name;
            tag.onclick = () => openInfo(rk);
            tags.appendChild(tag);
        });
    }

    const btn = document.getElementById('add-to-flask-btn');
    if (btn) {
        btn.onclick = () => {
            addToFlask(key);
            switchView('lab');
        };
    }

    switchView('info');
}

// --- Колба ---
function addToFlask(key) {
    if (!database[key]) return;
    if (flask.includes(key)) {
        haptic('medium');
        return;
    }
    if (flask.length >= 2) {
        // заменяем второй
        flask[1] = key;
    } else {
        flask.push(key);
    }
    haptic('medium');
    updateFlaskUI();
    switchView('lab');
}

function resetFlask() {
    flask = [];
    if (bubblesSvg) bubblesSvg.innerHTML = '';
    updateFlaskUI();
    haptic('medium');
}

function setLiquid(heightPct, color) {
    // heightPct: 0..1 от дна
    if (!liquidSvg) return;
    const h = Math.max(0, Math.min(1, heightPct)) * LIQUID_MAX_H;
    liquidSvg.setAttribute('height', String(h));
    liquidSvg.setAttribute('y', String(LIQUID_BOTTOM - h));
    liquidSvg.setAttribute('fill', color || 'transparent');
    liquidSvg.style.transition = 'y 0.5s ease, height 0.5s ease';
}

function updateFlaskUI() {
    if (labelsEl) labelsEl.innerHTML = '';
    if (bubblesSvg) bubblesSvg.innerHTML = '';

    if (labelsEl) {
        flask.forEach(k => {
            const d = database[k];
            const chip = document.createElement('span');
            chip.className = 'flask-chip';
            chip.textContent = d ? d.sym : k;
            chip.style.borderColor = d?.color || '#fff';
            labelsEl.appendChild(chip);
        });
    }

    if (flask.length === 0) {
        setLiquid(0, 'transparent');
        titleEl.textContent = 'Пустая колба';
        descEl.textContent = 'Добавьте два компонента для реакции.';
        return;
    }

    if (flask.length === 1) {
        const d = database[flask[0]];
        setLiquid(0.28, d?.color || '#3498db');
        titleEl.textContent = d ? d.name : flask[0];
        descEl.textContent = 'Добавьте второй компонент.';
        return;
    }

    // Два реагента
    const k = reactionKey(flask[0], flask[1]);
    const rx = reactionsMap[k];
    const c1 = database[flask[0]]?.color;
    const c2 = database[flask[1]]?.color;
    const color = rx?.color || c1 || c2 || '#2ecc71';

    setLiquid(0.55, color);

    if (rx) {
        titleEl.textContent = `${rx.emoji || '⚗️'} ${rx.title}`;
        const parts = [];
        if (rx.equation) parts.push(rx.equation);
        if (rx.desc) parts.push(rx.desc);
        else if (rx.effect) parts.push(rx.effect);
        descEl.textContent = parts.join(' — ') || 'Реакция прошла.';
        if (rx.bubbles) spawnBubbles();
    } else {
        titleEl.textContent = 'Смесь';
        descEl.textContent = `${database[flask[0]]?.name || flask[0]} + ${database[flask[1]]?.name || flask[1]}. Известной реакции в базе нет.`;
    }
}

function spawnBubbles() {
    if (!bubblesSvg) return;
    bubblesSvg.innerHTML = '';
    // Пузырьки внутри области тела (примерно x=50..150, y=120..240)
    for (let i = 0; i < 10; i++) {
        const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        const r = 2 + Math.random() * 3.5;
        const cx = 55 + Math.random() * 90;
        const cy = 200 + Math.random() * 35;
        c.setAttribute('cx', cx);
        c.setAttribute('cy', cy);
        c.setAttribute('r', r);
        c.setAttribute('fill', 'rgba(255,255,255,0.55)');
        c.style.animation = `svgRise ${1.2 + Math.random()}s ease-in infinite`;
        c.style.animationDelay = (Math.random() * 1.1) + 's';
        bubblesSvg.appendChild(c);
    }
}

// --- Поиск ---
searchInput?.addEventListener('input', () => {
    const q = searchInput.value.trim().toLowerCase();
    if (!q) {
        renderGrid(allKeys);
        return;
    }
    const filtered = allKeys.filter(k => {
        const d = database[k];
        return (
            k.toLowerCase().includes(q) ||
            d.name.toLowerCase().includes(q) ||
            d.sym.toLowerCase().includes(q) ||
            (d.type && d.type.toLowerCase().includes(q))
        );
    });
    renderGrid(filtered);
});

document.getElementById('reset-btn')?.addEventListener('click', resetFlask);

// Старт
loadData();
