const tg = window.Telegram?.WebApp;
if (tg) { tg.ready(); tg.expand(); }

const CATEGORY_COLORS = {
    alkali: '#f1c40f', alkaline: '#e67e22', transition: '#95a5a6',
    'post-transition': '#bdc3c7', metalloid: '#1abc9c', nonmetal: '#3498db',
    halogen: '#9b59b6', noble: '#8e44ad', acid: '#e74c3c', base: '#9b59b6',
    oxide: '#e67e22', gas: '#5dade2', salt: '#aab7b8', organic: '#27ae60',
    water: '#2980b9', other: '#7f8c8d',
};
const CATEGORY_RU = {
    alkali: 'Щелочной металл', alkaline: 'Щёлочноземельный',
    transition: 'Переходный металл', 'post-transition': 'Постпереходный',
    metalloid: 'Металлоид', nonmetal: 'Неметалл', halogen: 'Галоген',
    noble: 'Инертный газ', acid: 'Кислота', base: 'Основание',
    oxide: 'Оксид', gas: 'Газ', salt: 'Соль', organic: 'Органика',
    water: 'Вода / растворитель', other: 'Вещество',
};

let database = {};
let reactionsMap = {};
let elementsList = [];
let moleculeKeys = [];
let solubilityData = null;
let flask = [];
let burnerOn = false;
let currentKey = null;
let lastView = 'lab';
let activeCategory = 'all';

const liquidSvg = document.getElementById('liquid-svg');
const bubblesSvg = document.getElementById('bubbles-svg');
const titleEl = document.getElementById('reaction-title');
const descEl = document.getElementById('reaction-desc');
const labelsEl = document.getElementById('flask-labels');
const LIQUID_BOTTOM = 248;
const LIQUID_MAX_H = 140;

function haptic(type = 'light') {
    try { tg?.HapticFeedback?.impactOccurred(type); } catch (_) {}
}
function reactionKey(a, b) {
    return [a, b].sort().join('+');
}
function prettySym(s) {
    if (!s) return s;
    return String(s).replace(/(\d+)/g, (_, n) =>
        n.split('').map(d => '₀₁₂₃₄₅₆₇₈₉'[+d]).join('')
    );
}

async function loadData() {
    try {
        const [els, mols, reacts, sol] = await Promise.all([
            fetch('elements.json').then(r => r.json()),
            fetch('molecules.json').then(r => r.json()),
            fetch('reactions.json').then(r => r.json()),
            fetch('solubility.json').then(r => r.json()).catch(() => null),
        ]);
        solubilityData = sol;
        elementsList = els;

        for (const e of els) {
            database[e.symbol] = {
                key: e.symbol,
                sym: prettySym(e.symbol),
                formula: prettySym(e.symbol),
                name: e.name,
                color: CATEGORY_COLORS[e.category] || CATEGORY_COLORS.other,
                type: CATEGORY_RU[e.category] || e.category,
                category: e.category,
                desc: e.desc || `${e.name} — химический элемент.`,
                reacts: [],
                source: 'element',
                number: e.number,
                mass: e.mass,
                xpos: e.xpos, ypos: e.ypos,
                group: e.group, period: e.period,
                config: e.config,
            };
        }

        for (const m of mols) {
            const key = m.symbol;
            if (database[key] && database[key].source === 'element') continue;
            const formula = m.formula || prettySym(m.symbol);
            database[key] = {
                key,
                sym: formula,
                formula,
                name: m.name,
                color: CATEGORY_COLORS[m.category] || CATEGORY_COLORS.other,
                type: CATEGORY_RU[m.category] || m.category || 'Вещество',
                category: m.category || 'other',
                desc: m.desc || `${m.name}. Формула: ${formula}.`,
                reacts: [],
                source: 'molecule',
                emoji: m.emoji || '',
            };
            moleculeKeys.push(key);
        }

        for (const r of reacts) {
            if (!r.reactants || r.reactants.length !== 2) continue;
            const [a, b] = r.reactants;
            const k = reactionKey(a, b);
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
            if (database[a] && !database[a].reacts.includes(b)) database[a].reacts.push(b);
            if (database[b] && !database[b].reacts.includes(a)) database[b].reacts.push(a);
        }

        renderPeriodic(elementsList);
        renderSolubility();
        renderCategoryFilters();
        renderSubstances(moleculeKeys);
        document.getElementById('substances-count').textContent = String(moleculeKeys.length);
        console.log(`Загружено: ${Object.keys(database).length} веществ, ${Object.keys(reactionsMap).length} реакций`);
    } catch (err) {
        console.error(err);
        const tip = location.protocol === 'file:'
            ? 'Запусти: python serve.py → http://localhost:8000'
            : String(err.message || err);
        titleEl.textContent = 'Ошибка загрузки';
        descEl.textContent = tip;
    }
}

function pickReactionColor(a, b) {
    return database[a]?.color || database[b]?.color || '#2ecc71';
}

function switchView(viewId) {
    haptic('light');
    if (viewId !== 'info') lastView = viewId;
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active-view'));
    document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
    document.getElementById(`view-${viewId}`)?.classList.add('active-view');
    if (viewId !== 'info') {
        document.getElementById(`nav-${viewId}`)?.classList.add('active');
    }
}

// --- Периодическая таблица ---
function renderPeriodic(list) {
    const grid = document.getElementById('periodic-grid');
    if (!grid) return;
    grid.innerHTML = '';
    // 7 periods x 18 groups
    for (const e of list) {
        const cell = document.createElement('button');
        cell.className = 'pt-cell';
        cell.style.gridColumn = e.xpos;
        cell.style.gridRow = e.ypos;
        cell.style.setProperty('--c', CATEGORY_COLORS[e.category] || '#7f8c8d');
        cell.innerHTML = `<span class="pt-num">${e.number}</span><span class="pt-sym">${e.symbol}</span><span class="pt-name">${e.name}</span>`;
        cell.title = `${e.name} (${e.symbol})`;
        cell.onclick = () => openInfo(e.symbol);
        grid.appendChild(cell);
    }
}

// --- Растворимость ---
function renderSolubility() {
    const table = document.getElementById('sol-table');
    const legendEl = document.getElementById('solubility-legend');
    if (!table || !solubilityData) {
        if (table) table.innerHTML = '<tr><td>Нет данных растворимости</td></tr>';
        return;
    }
    const { anions, cations, legend } = solubilityData;
    if (legendEl) {
        legendEl.innerHTML = Object.entries(legend).map(([k, v]) =>
            `<span class="leg-item"><b class="sol-${k === '—' ? 'none' : k}">${k}</b> ${v}</span>`
        ).join('');
    }
    let html = '<thead><tr><th></th>';
    for (const a of anions) html += `<th>${a.label}</th>`;
    html += '</tr></thead><tbody>';
    for (const [cid, row] of Object.entries(cations)) {
        html += `<tr><th>${row.label}</th>`;
        for (const a of anions) {
            const val = row[a.id] || '—';
            const cls = val === '—' ? 'none' : val;
            html += `<td class="sol-${cls}">${val}</td>`;
        }
        html += '</tr>';
    }
    html += '</tbody>';
    table.innerHTML = html;
}

// --- Вещества ---
function renderCategoryFilters() {
    const wrap = document.getElementById('category-filters');
    if (!wrap) return;
    const cats = ['all', ...new Set(moleculeKeys.map(k => database[k]?.category).filter(Boolean))];
    wrap.innerHTML = '';
    cats.forEach(c => {
        const btn = document.createElement('button');
        btn.className = 'filter-btn' + (c === activeCategory ? ' active' : '');
        btn.textContent = c === 'all' ? 'Все' : (CATEGORY_RU[c] || c);
        btn.onclick = () => {
            activeCategory = c;
            renderCategoryFilters();
            filterSubstances();
        };
        wrap.appendChild(btn);
    });
}

function filterSubstances() {
    const q = (document.getElementById('search-substances')?.value || '').trim().toLowerCase();
    let keys = moleculeKeys.filter(k => {
        const d = database[k];
        if (!d) return false;
        if (activeCategory !== 'all' && d.category !== activeCategory) return false;
        if (!q) return true;
        return k.toLowerCase().includes(q) || d.name.toLowerCase().includes(q) ||
            (d.formula || '').toLowerCase().includes(q) || (d.sym || '').toLowerCase().includes(q);
    });
    renderSubstances(keys);
}

function renderSubstances(keys) {
    const grid = document.getElementById('substances-grid');
    if (!grid) return;
    grid.innerHTML = '';
    if (!keys.length) {
        grid.innerHTML = '<div class="loading">Ничего не найдено</div>';
        return;
    }
    for (const key of keys) {
        const data = database[key];
        if (!data) continue;
        const card = document.createElement('div');
        card.className = 'chem-card';
        card.style.setProperty('--color', data.color);
        card.innerHTML = `
            <div class="sym">${data.formula || data.sym}</div>
            <div class="name">${data.name}</div>
            <div class="cat">${data.type}</div>
        `;
        card.onclick = () => { haptic('light'); openInfo(key); };
        grid.appendChild(card);
    }
}

// --- Инфо-книжка ---
function openInfo(key) {
    currentKey = key;
    const data = database[key];
    if (!data) return;

    const symEl = document.getElementById('info-symbol');
    const formula = data.formula || data.sym || key;
    symEl.textContent = data.sym || formula;
    symEl.style.color = data.color;
    symEl.style.borderColor = data.color;

    document.getElementById('info-name').textContent = data.name || key;
    document.getElementById('info-type').textContent = data.type || '';
    const formulaEl = document.getElementById('info-formula');
    if (formulaEl) {
        formulaEl.textContent = `Формула: ${formula}`;
        formulaEl.style.display = 'block';
    }

    // Описание: если пустое — всё равно показываем формулу
    let desc = data.desc;
    if (!desc || desc.trim() === '') {
        desc = `${data.name || key}. Формула: ${formula}.`;
    } else if (!desc.includes(formula) && formula) {
        desc = `${desc} Формула: ${formula}.`;
    }
    document.getElementById('info-desc').textContent = desc;

    const tags = document.getElementById('info-reacts');
    const empty = document.getElementById('info-reacts-empty');
    tags.innerHTML = '';
    const list = (data.reacts || []).filter(k => database[k]);
    if (!list.length) {
        if (empty) {
            empty.style.display = 'block';
            empty.textContent = `В базе пока нет известных реакций. Формула: ${formula}.`;
        }
    } else {
        if (empty) empty.style.display = 'none';
        list.forEach(rk => {
            const d = database[rk];
            const tag = document.createElement('span');
            tag.className = 'tag';
            tag.textContent = d.formula || d.sym || rk;
            tag.title = d.name;
            tag.onclick = () => openInfo(rk);
            tags.appendChild(tag);
        });
    }

    const btn = document.getElementById('add-to-flask-btn');
    if (btn) {
        btn.onclick = () => { addToFlask(key); switchView('lab'); };
    }
    switchView('info');
}

document.getElementById('info-back-btn')?.addEventListener('click', () => {
    switchView(lastView || 'lab');
});

// --- Колба ---
function addToFlask(key) {
    if (!database[key]) return;
    if (flask.includes(key)) { haptic('medium'); return; }
    if (flask.length >= 2) flask[1] = key;
    else flask.push(key);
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
    if (!liquidSvg) return;
    const h = Math.max(0, Math.min(1, heightPct)) * LIQUID_MAX_H;
    liquidSvg.setAttribute('height', String(h));
    liquidSvg.setAttribute('y', String(LIQUID_BOTTOM - h));
    liquidSvg.setAttribute('fill', color || 'transparent');
}

function updateFlaskUI() {
    if (labelsEl) labelsEl.innerHTML = '';
    if (bubblesSvg) bubblesSvg.innerHTML = '';

    if (labelsEl) {
        flask.forEach(k => {
            const d = database[k];
            const chip = document.createElement('span');
            chip.className = 'flask-chip';
            chip.textContent = d ? (d.formula || d.sym) : k;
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
        descEl.textContent = `Формула: ${d?.formula || d?.sym || flask[0]}. Добавьте второй компонент.`;
        return;
    }

    const k = reactionKey(flask[0], flask[1]);
    const rx = reactionsMap[k];
    const c1 = database[flask[0]]?.color;
    const c2 = database[flask[1]]?.color;
    setLiquid(0.55, rx?.color || c1 || c2 || '#2ecc71');

    if (rx) {
        titleEl.textContent = `${rx.emoji || '⚗️'} ${rx.title}`;
        const parts = [];
        if (rx.equation) parts.push(rx.equation);
        if (rx.desc) parts.push(rx.desc);
        else if (rx.effect) parts.push(rx.effect);
        descEl.textContent = parts.join(' — ') || 'Реакция прошла.';
        if (rx.bubbles) spawnBubbles();
    } else {
        const a = database[flask[0]];
        const b = database[flask[1]];
        titleEl.textContent = 'Смесь';
        descEl.textContent =
            `${a?.name || flask[0]} (${a?.formula || flask[0]}) + ${b?.name || flask[1]} (${b?.formula || flask[1]}). ` +
            'Известной реакции в базе нет.';
    }
}

function spawnBubbles() {
    if (!bubblesSvg) return;
    bubblesSvg.innerHTML = '';
    for (let i = 0; i < 10; i++) {
        const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        c.setAttribute('cx', 55 + Math.random() * 90);
        c.setAttribute('cy', 200 + Math.random() * 35);
        c.setAttribute('r', 2 + Math.random() * 3.5);
        c.setAttribute('fill', 'rgba(255,255,255,0.55)');
        c.style.animation = `svgRise ${1.2 + Math.random()}s ease-in infinite`;
        c.style.animationDelay = (Math.random() * 1.1) + 's';
        bubblesSvg.appendChild(c);
    }
}

// Поиск
document.getElementById('search-periodic')?.addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    if (!q) { renderPeriodic(elementsList); return; }
    const filtered = elementsList.filter(el =>
        el.symbol.toLowerCase().includes(q) || el.name.toLowerCase().includes(q)
    );
    renderPeriodic(filtered);
});
document.getElementById('search-substances')?.addEventListener('input', filterSubstances);
document.getElementById('reset-btn')?.addEventListener('click', resetFlask);


// ========== ИНТЕРЕСНЫЕ ФИШКИ ==========
const FACTS = [
    'Золото можно растянуть в нить длиной в несколько километров из 1 грамма.',
    'Вода — одно из немногих веществ, которое расширяется при замерзании.',
    'Азот составляет около 78% воздуха, которым мы дышим.',
    'Реакция натрия с водой настолько бурная, что металл «бегает» по поверхности.',
    'Алмаз и графит — оба из углерода, но с разной кристаллической решёткой.',
    'Кислота в желудочном соке — соляная (HCl), она помогает переваривать пищу.',
    'Гелий был сначала открыт на Солнце по спектру, а не на Земле.',
    'Озон (O₃) в стратосфере защищает нас от ультрафиолета.',
    'Медь придаёт зелёный цвет патине на старых крышах и статуях.',
    'Перекись водорода H₂O₂ разлагается на воду и кислород — отсюда пузырьки.',
];

const foundKey = 'chemlab_found_reactions';
function getFound() {
    try { return new Set(JSON.parse(localStorage.getItem(foundKey) || '[]')); }
    catch { return new Set(); }
}
function saveFound(set) {
    localStorage.setItem(foundKey, JSON.stringify([...set]));
}
function markFound(a, b) {
    const set = getFound();
    set.add(reactionKey(a, b));
    saveFound(set);
    updateStats();
}
function updateStats() {
    const found = getFound();
    const elF = document.getElementById('stat-found');
    const elT = document.getElementById('stat-total');
    if (elF) elF.textContent = String(found.size);
    if (elT) elT.textContent = String(Object.keys(reactionsMap).length);
}
function showRandomFact() {
    const el = document.getElementById('fact-line');
    if (!el) return;
    el.textContent = '💡 ' + FACTS[Math.floor(Math.random() * FACTS.length)];
}
function flashFlask() {
    const area = document.querySelector('.flask-area');
    if (!area) return;
    area.classList.remove('flash');
    void area.offsetWidth;
    area.classList.add('flash');
}

function randomReaction() {
    const keys = Object.keys(reactionsMap);
    if (!keys.length) return;
    const k = keys[Math.floor(Math.random() * keys.length)];
    const rx = reactionsMap[k];
    const [a, b] = rx.reactants;
    if (!database[a] || !database[b]) return;
    flask = [a, b];
    markFound(a, b);
    updateFlaskUI();
    flashFlask();
    switchView('lab');
    haptic('medium');
}

function startQuiz() {
    const entries = Object.entries(reactionsMap).filter(([, rx]) =>
        rx.reactants.every(r => database[r])
    );
    if (entries.length < 4) return;
    const [key, rx] = entries[Math.floor(Math.random() * entries.length)];
    const [a, b] = rx.reactants;
    flask = [a, b];
    updateFlaskUI();
    switchView('lab');

    const correct = rx.title || rx.equation || 'Реакция';
    const wrongs = entries.map(([, r]) => r.title || r.equation).filter(t => t && t !== correct);
    const opts = [correct];
    while (opts.length < 4 && wrongs.length) {
        const i = Math.floor(Math.random() * wrongs.length);
        const t = wrongs.splice(i, 1)[0];
        if (!opts.includes(t)) opts.push(t);
    }
    for (let i = opts.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [opts[i], opts[j]] = [opts[j], opts[i]];
    }

    const overlay = document.getElementById('quiz-overlay');
    document.getElementById('quiz-question').textContent = 'Что это за реакция?';
    document.getElementById('quiz-equation').textContent =
        `${database[a].formula || a} + ${database[b].formula || b}`;
    const fb = document.getElementById('quiz-feedback');
    fb.textContent = '';
    fb.className = 'quiz-feedback';
    const optEl = document.getElementById('quiz-options');
    optEl.innerHTML = '';
    opts.forEach(text => {
        const btn = document.createElement('button');
        btn.className = 'quiz-opt';
        btn.textContent = text;
        btn.onclick = () => {
            [...optEl.querySelectorAll('button')].forEach(b => b.disabled = true);
            if (text === correct) {
                btn.classList.add('correct');
                fb.textContent = '✅ Верно! ' + (rx.equation || '');
                fb.className = 'quiz-feedback ok';
                markFound(a, b);
                flashFlask();
                if (rx.bubbles) spawnBubbles();
            } else {
                btn.classList.add('wrong');
                fb.textContent = '❌ Неверно. Правильно: ' + correct;
                fb.className = 'quiz-feedback bad';
            }
        };
        optEl.appendChild(btn);
    });
    overlay.classList.remove('hidden');
}

// --- Спиртовка ---
function updateSteam() {
    const flaskEl = document.querySelector('.flask');
    if (!flaskEl) return;
    flaskEl.querySelectorAll('.steam').forEach(n => n.remove());
    if (!burnerOn || flask.length === 0) return;
    for (let i = 0; i < 5; i++) {
        const s = document.createElement('div');
        s.className = 'steam';
        s.style.left = (38 + Math.random() * 24) + '%';
        s.style.animationDelay = (Math.random() * 1.1) + 's';
        s.style.animationDuration = (1.1 + Math.random() * 0.7) + 's';
        flaskEl.appendChild(s);
    }
}

function setBurner(on) {
    burnerOn = !!on;
    const lamp = document.getElementById('spirit-lamp');
    const state = document.getElementById('spirit-state');
    const toggle = document.getElementById('spirit-toggle');
    const flaskEl = document.querySelector('.flask');
    if (lamp) lamp.classList.toggle('on', burnerOn);
    if (state) state.textContent = burnerOn ? 'Горит — колба нагревается' : 'Потушена';
    if (toggle) toggle.textContent = burnerOn ? 'Потушить' : 'Зажечь';
    if (flaskEl) flaskEl.classList.toggle('heating', burnerOn);
    updateSteam();
    if (burnerOn && flask.length >= 1) spawnBubbles();
    if (descEl && flask.length > 0) {
        const base = (descEl.dataset.base || descEl.textContent).replace(/\s*🔥.*$/, '');
        descEl.dataset.base = base;
        descEl.textContent = burnerOn ? base + ' 🔥 Подогрев.' : base;
    }
    haptic(burnerOn ? 'medium' : 'light');
}

function toggleBurner(e) {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    setBurner(!burnerOn);
}

// wrap updateFlaskUI once
(function() {
    const _uf = updateFlaskUI;
    updateFlaskUI = function() {
        _uf();
        if (flask.length === 2) {
            const k = reactionKey(flask[0], flask[1]);
            if (reactionsMap[k]) {
                markFound(flask[0], flask[1]);
                flashFlask();
            }
        }
        if (descEl) {
            descEl.dataset.base = descEl.textContent.replace(/\s*🔥.*$/, '');
            if (burnerOn && flask.length > 0) {
                descEl.textContent = descEl.dataset.base + ' 🔥 Подогрев.';
                updateSteam();
            }
        }
    };
})();


// ========== УРОК (школьная программа) ==========
const LESSONS = [
    {
        id: 'neutral_naoh_hcl',
        title: 'Нейтрализация щелочи кислотой',
        topic: 'Кислоты и основания · 8–9 класс',
        a: 'NaOH', b: 'HCl',
        goal: 'Провести реакцию нейтрализации и получить соль и воду.',
        equation: 'NaOH + HCl → NaCl + H₂O',
        theory: 'Кислота и щёлочь обмениваются: образуется соль (NaCl) и вода. Это типичная реакция нейтрализации. Индикатор (если был) изменил бы окраску.',
    },
    {
        id: 'zn_hcl',
        title: 'Металл + кислота',
        topic: 'Свойства металлов · 8–9 класс',
        a: 'Zn', b: 'HCl',
        goal: 'Получить водород действием кислоты на металл.',
        equation: 'Zn + 2HCl → ZnCl₂ + H₂↑',
        theory: 'Активные металлы вытесняют водород из разбавленных кислот. Наблюдается выделение газа H₂. Цинк стоит в ряду активности до водорода.',
    },
    {
        id: 'na_water',
        title: 'Щелочной металл и вода',
        topic: 'Щелочные металлы · 9 класс',
        a: 'Na', b: 'H2O',
        goal: 'Показать бурную реакцию натрия с водой.',
        equation: '2Na + 2H₂O → 2NaOH + H₂↑',
        theory: 'Натрий энергично реагирует с водой: образуется щёлочь и водород. В реальной лаборатории опыт проводят с осторожностью, маленьким кусочком металла.',
    },
    {
        id: 'precipitate',
        title: 'Реакция обмена с осадком',
        topic: 'Растворимость · 8–9 класс',
        a: 'AgNO3', b: 'NaCl',
        goal: 'Получить нерастворимый осадок хлорида серебра.',
        equation: 'AgNO₃ + NaCl → AgCl↓ + NaNO₃',
        theory: 'По таблице растворимости AgCl — нерастворим (Н). Реакции ионного обмена идут до конца, если выпадает осадок, газ или вода.',
    },
    {
        id: 'baso4',
        title: 'Качественная реакция на сульфат',
        topic: 'Аналитика · 9 класс',
        a: 'Na2SO4', b: 'BaCl2',
        goal: 'Обнаружить сульфат-ион по осадку BaSO₄.',
        equation: 'Na₂SO₄ + BaCl₂ → BaSO₄↓ + 2NaCl',
        theory: 'Белый осадок сульфата бария нерастворим в кислотах. Это характерная реакция на SO₄²⁻.',
    },
    {
        id: 'cu_hno3',
        title: 'Медь и азотная кислота',
        topic: 'Особенности HNO₃ · 9 класс',
        a: 'Cu', b: 'HNO3',
        goal: 'Показать, что медь растворяется в азотной кислоте.',
        equation: 'Cu + 4HNO₃ → Cu(NO₃)₂ + 2NO₂↑ + 2H₂O',
        theory: 'Медь не вытесняет водород из HCl, но растворяется в HNO₃ из-за окислительных свойств азотной кислоты. Выделяется бурый газ NO₂.',
    },
    {
        id: 'limewater',
        title: 'Известковая вода и CO₂',
        topic: 'Оксиды · 8–9 класс',
        a: 'CO2', b: 'Ca(OH)2',
        goal: 'Обнаружить углекислый газ по помутнению.',
        equation: 'CO₂ + Ca(OH)₂ → CaCO₃↓ + H₂O',
        theory: 'Классический способ обнаружения CO₂: известковая вода мутнеет из-за осадка карбоната кальция.',
    },
    {
        id: 'combustion_c',
        title: 'Горение углерода',
        topic: 'Окисление · 8 класс',
        a: 'C', b: 'O2',
        goal: 'Записать реакцию горения угля.',
        equation: 'C + O₂ → CO₂',
        theory: 'Горение — реакция с кислородом, выделяется тепло и свет. Продукт полного сгорания углерода — CO₂.',
    },
];

const lessonDoneKey = 'chemlab_lesson_done';
function getLessonDone() {
    try { return new Set(JSON.parse(localStorage.getItem(lessonDoneKey) || '[]')); }
    catch { return new Set(); }
}
function saveLessonDone(set) {
    localStorage.setItem(lessonDoneKey, JSON.stringify([...set]));
}

function renderLessons() {
    const list = document.getElementById('lesson-list');
    const doneEl = document.getElementById('lesson-done');
    const totalEl = document.getElementById('lesson-total');
    if (!list) return;
    const done = getLessonDone();
    if (totalEl) totalEl.textContent = String(LESSONS.length);
    if (doneEl) doneEl.textContent = String([...done].filter(id => LESSONS.some(l => l.id === id)).length);

    list.innerHTML = '';
    LESSONS.forEach(les => {
        const ok = done.has(les.id) && database[les.a] && database[les.b];
        // still show even if reagents missing
        const card = document.createElement('div');
        card.className = 'lesson-card' + (done.has(les.id) ? ' done' : '');
        card.innerHTML = `
            <h4>${les.title}${done.has(les.id) ? '<span class="lesson-badge">сделано</span>' : ''}</h4>
            <div class="lesson-meta">${les.topic}</div>
            <p>${les.goal}</p>
            <div class="lesson-eq">${les.equation}</div>
            <div class="lesson-actions">
                <button type="button" class="lesson-run" data-id="${les.id}">В колбу</button>
                <button type="button" class="lesson-theory-btn" data-theory="${les.id}">Теория</button>
            </div>
            <div class="lesson-theory" id="theory-${les.id}">${les.theory}</div>
        `;
        list.appendChild(card);
    });

    list.querySelectorAll('.lesson-run').forEach(btn => {
        btn.addEventListener('click', () => runLesson(btn.dataset.id));
    });
    list.querySelectorAll('.lesson-theory-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const el = document.getElementById('theory-' + btn.dataset.theory);
            if (el) el.classList.toggle('open');
        });
    });
}

function runLesson(id) {
    const les = LESSONS.find(l => l.id === id);
    if (!les) return;
    if (!database[les.a] || !database[les.b]) {
        alert('Реагенты для этого опыта не найдены в базе.');
        return;
    }
    flask = [les.a, les.b];
    const done = getLessonDone();
    done.add(id);
    saveLessonDone(done);
    updateFlaskUI();
    flashFlask();
    if (reactionsMap[reactionKey(les.a, les.b)]?.bubbles) spawnBubbles();
    switchView('lab');
    // показать цель в описании
    if (titleEl) titleEl.textContent = 'Урок: ' + les.title;
    if (descEl) {
        descEl.dataset.base = les.equation + ' — ' + les.goal;
        descEl.textContent = descEl.dataset.base + (burnerOn ? ' 🔥 Подогрев.' : '');
    }
    renderLessons();
    haptic('medium');
}


function bindUI() {
    document.getElementById('spirit-toggle')?.addEventListener('click', toggleBurner);
    document.getElementById('random-btn')?.addEventListener('click', randomReaction);
    document.getElementById('quiz-btn')?.addEventListener('click', startQuiz);
    document.getElementById('quiz-close')?.addEventListener('click', () => {
        document.getElementById('quiz-overlay')?.classList.add('hidden');
    });
}


const _load = loadData;
loadData = async function() {
    await _load();
    updateStats();
    showRandomFact();
    bindUI();
    renderLessons();
    setInterval(showRandomFact, 20000);
};

loadData();
