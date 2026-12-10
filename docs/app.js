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
const liquidEl = document.getElementById('liquid');
const bubblesEl = document.getElementById('bubbles');
const titleEl = document.getElementById('reaction-title');
const descEl = document.getElementById('reaction-desc');
const gridEl = document.getElementById('elements-grid');
const labelsEl = document.getElementById('flask-labels');
const searchInput = document.getElementById('search-input');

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
        gridEl.innerHTML = `<div class="loading">Не удалось загрузить данные.<br>${err.message}</div>`;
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

    document.getElementById('info-symbol').textContent = data.sym;
    document.getElementById('info-symbol').style.color = data.color;
    document.getElementById('info-name').textContent = data.name;
    document.getElementById('info-type').textContent = data.type;
    document.getElementById('info-desc').textContent = data.desc;

    const tags = document.getElementById('info-reacts');
    tags.innerHTML = '';
    if (data.reacts && data.reacts.length) {
        data.reacts.slice(0, 24).forEach(rk => {
            const partner = database[rk];
            const tag = document.createElement('span');
            tag.className = 'tag';
            tag.textContent = partner ? partner.sym : rk;
            tag.title = partner ? partner.name : rk;
            tag.onclick = () => openInfo(rk);
            tags.appendChild(tag);
        });
    } else {
        tags.innerHTML = '<span class="tag">Нет данных о реакциях</span>';
    }

    const btn = document.getElementById('add-to-flask-btn');
    btn.disabled = flask.length >= 2 && !flask.includes(key);
    btn.onclick = () => addToFlask(key);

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
    updateFlaskUI();
    haptic('light');
}

function updateFlaskUI() {
    labelsEl.innerHTML = '';
    bubblesEl.innerHTML = '';

    if (flask.length === 0) {
        liquidEl.style.height = '0%';
        liquidEl.style.setProperty('--liquid-color', 'transparent');
        titleEl.textContent = 'Пустая колба';
        descEl.textContent = 'Добавьте два компонента для реакции.';
        return;
    }

    // Подписи
    flask.forEach(k => {
        const d = database[k];
        const chip = document.createElement('span');
        chip.className = 'flask-chip';
        chip.textContent = d ? d.sym : k;
        chip.style.borderColor = d?.color || '#fff';
        labelsEl.appendChild(chip);
    });

    if (flask.length === 1) {
        const d = database[flask[0]];
        liquidEl.style.height = '28%';
        liquidEl.style.setProperty('--liquid-color', d?.color || '#3498db');
        titleEl.textContent = d ? d.name : flask[0];
        descEl.textContent = 'Добавьте второй компонент.';
        return;
    }

    // Два реагента — ищем реакцию
    const k = reactionKey(flask[0], flask[1]);
    const rx = reactionsMap[k];
    const c1 = database[flask[0]]?.color;
    const c2 = database[flask[1]]?.color;

    liquidEl.style.height = '55%';
    liquidEl.style.setProperty('--liquid-color', rx?.color || c1 || c2 || '#2ecc71');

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
    bubblesEl.innerHTML = '';
    for (let i = 0; i < 10; i++) {
        const b = document.createElement('div');
        b.className = 'bubble';
        const size = 4 + Math.random() * 8;
        b.style.width = size + 'px';
        b.style.height = size + 'px';
        b.style.left = (15 + Math.random() * 70) + '%';
        b.style.animationDelay = (Math.random() * 1.2) + 's';
        b.style.animationDuration = (1.0 + Math.random() * 1.0) + 's';
        bubblesEl.appendChild(b);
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
