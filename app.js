/**
 * app.js — ThermoMonitor (Updated with BLE Limit & Alerts)
 * Modular architecture: Storage | State | UI | Bubbles | BLEManager | App
 */

'use strict';

/* ═══════════════════════════════════════════
   MODULE: Storage
   Handles localStorage persistence
═══════════════════════════════════════════ */
const Storage = (() => {
  const KEY = 'thermomonitor_history';
  const LIMIT_KEY = 'thermomonitor_limit';

  function load() {
    try {
      return JSON.parse(localStorage.getItem(KEY)) || [];
    } catch {
      return [];
    }
  }

  function save(data) {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch (e) {
      console.warn('Storage unavailable:', e);
    }
  }

  function saveLimit(limit) {
    localStorage.setItem(LIMIT_KEY, limit);
  }

  function loadLimit() {
    return parseFloat(localStorage.getItem(LIMIT_KEY)) || 35.0;
  }

  function clear() {
    localStorage.removeItem(KEY);
  }

  return { load, save, saveLimit, loadLimit, clear };
})();

/* ═══════════════════════════════════════════
   MODULE: State
   Single source of truth for app data
═══════════════════════════════════════════ */
const State = (() => {
  let history = [];
  let unit = 'C'; // 'C' | 'F'
  let tempLimit = 35.0; 
  let listeners = [];

  function subscribe(fn) {
    listeners.push(fn);
  }

  function notify(event) {
    listeners.forEach(fn => fn(event));
  }

  function addReading(celsiusValue) {
    const record = {
      id:         Date.now(),
      celsius:    celsiusValue,
      timestamp:  new Date().toISOString(),
    };
    history.unshift(record); 
    if (history.length > 50) history = history.slice(0, 50);
    Storage.save(history);
    notify({ type: 'add', record });
  }

  function setLimit(val) {
    tempLimit = val;
    Storage.saveLimit(val);
    notify({ type: 'limit_updated', limit: val });
  }

  function clearHistory() {
    history = [];
    Storage.clear();
    notify({ type: 'clear' });
  }

  function setUnit(u) {
    unit = u;
    notify({ type: 'unit', unit });
  }

  function getHistory()   { return [...history]; }
  function getLatest()    { return history[0] || null; }
  function getUnit()      { return unit; }
  function getLimit()     { return tempLimit; }

  function loadFromStorage() {
    history = Storage.load();
    tempLimit = Storage.loadLimit();
    notify({ type: 'load' });
  }

  function getStats() {
    if (!history.length) return null;
    const temps = history.map(r => r.celsius);
    return {
      min: Math.min(...temps),
      max: Math.max(...temps),
      avg: temps.reduce((a, b) => a + b, 0) / temps.length,
    };
  }

  return {
    subscribe, addReading, clearHistory,
    setUnit, getHistory, getLatest, getLimit, setLimit,
    getUnit, loadFromStorage, getStats,
  };
})();

/* ═══════════════════════════════════════════
   MODULE: Bubbles
   Animated background bubble system
═══════════════════════════════════════════ */
const Bubbles = (() => {
  const BUBBLE_CONFIG = [
    { size:  14, delay:  0, duration: 9,  left: '8%',  drift: '18px'  },
    { size:  22, delay:  1, duration: 12, left: '18%', drift: '-12px' },
    { size:  10, delay:  2, duration: 8,  left: '30%', drift: '8px'   },
    { size:  32, delay:  0, duration: 15, left: '42%', drift: '-20px' },
    { size:  16, delay:  3, duration: 10, left: '55%', drift: '14px'  },
    { size:  8,  delay:  1, duration: 7,  left: '65%', drift: '-6px'   },
    { size:  26, delay:  4, duration: 13, left: '74%', drift: '22px'  },
    { size:  12, delay:  2, duration: 9,  left: '84%', drift: '-10px' },
    { size:  20, delay:  0, duration: 11, left: '92%', drift: '16px'  },
    { size:  18, delay:  5, duration: 10, left: '23%', drift: '-14px' },
    { size:  9,  delay:  3, duration: 8,  left: '48%', drift: '10px'   },
    { size:  28, delay:  6, duration: 14, left: '70%', drift: '-18px' },
    { size:  15, delay:  1, duration: 9,  left: '36%', drift: '12px'  },
    { size:  11, delay:  4, duration: 7,  left: '58%', drift: '-8px'  },
    { size:  35, delay:  2, duration: 16, left: '12%', drift: '24px'  },
  ];

  function init(containerId) {
    const container = document.getElementById(containerId);
    if (!container) return;

    BUBBLE_CONFIG.forEach(cfg => {
      const el = document.createElement('div');
      el.className = 'bubble';
      el.style.cssText = `
        width:              ${cfg.size}px;
        height:             ${cfg.size}px;
        left:               ${cfg.left};
        --drift:            ${cfg.drift};
        animation-duration: ${cfg.duration}s;
        animation-delay:    -${cfg.delay}s;
      `;
      container.appendChild(el);
    });
  }

  return { init };
})();

/* ═══════════════════════════════════════════
   MODULE: UI
   All DOM reads/writes and rendering
═══════════════════════════════════════════ */
const UI = (() => {
  const $ = id => document.getElementById(id);

  const els = {
    tempValue:       $('tempValue'),
    tempGaugeFill:   $('tempGaugeFill'),
    statMin:         $('statMin'),
    statAvg:         $('statAvg'),
    statMax:         $('statMax'),
    btnGenerate:     $('btnGenerate'),
    btnClear:        $('btnClear'),
    btnManual:       $('btnManual'),
    btnCelsius:      $('btnCelsius'),
    btnFahrenheit:   $('btnFahrenheit'),
    btnKelvin:       $('btnKelvin'),
    manualTemp:      $('manualTemp'),
    historyList:     $('historyList'),
    historyEmpty:    $('historyEmpty'),
    historyCount:    $('historyCount'),
    sparklineCanvas: $('sparklineCanvas'),
    footerTime:      $('footerTime'),
    // Elementos do Limite e Alerta
    tempLimitInput:  $('tempLimit'),
    btnSetLimit:     $('btnSetLimit'),
    alertOverlay:    $('alertOverlay'),
    alertMessage:    $('alertMessage')
  };

  function celsiusToFahrenheit(c) { return c * 9 / 5 + 32; }
  function celsiusToKelvin(c) { return c + 273.15; }

  function formatTemp(celsius, unit) {
    let val;
    if (unit === 'F') val = celsiusToFahrenheit(celsius);
    else if (unit === 'K') val = celsiusToKelvin(celsius);
    else val = celsius;
    return val.toFixed(1);
  }

  function tempTag(celsius) {
    if (celsius < 15) return { label: 'Frio',   cls: 'tag--cold' };
    if (celsius < 28) return { label: 'Normal', cls: 'tag--ok'   };
    if (celsius < 37) return { label: 'Quente', cls: 'tag--warm' };
    return               { label: 'Muito Q.', cls: 'tag--hot'  };
  }

  function gaugePercent(celsius) {
    const pct = ((celsius + 10) / 60) * 100;
    return Math.min(100, Math.max(0, pct));
  }

  function formatTime(isoString) {
    return new Date(isoString).toLocaleTimeString('pt-BR', {
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    });
  }

  function animateValue(el) {
    el.classList.remove('updating');
    void el.offsetWidth;
    el.classList.add('updating');
  }

  function renderCurrentTemp(celsius) {
    const unit    = State.getUnit();
    const display = celsius !== null ? formatTemp(celsius, unit) : '--';
    animateValue(els.tempValue);
    els.tempValue.textContent = display + (celsius !== null ? (unit === 'C' ? '°C' : unit === 'F' ? '°F' : '°K') : '');
    const pct = celsius !== null ? gaugePercent(celsius) : 0;
    els.tempGaugeFill.style.width = pct + '%';
  }

  function renderStats() {
    const stats = State.getStats();
    const unit  = State.getUnit();
    if (!stats) {
      els.statMin.textContent = '--'; els.statAvg.textContent = '--'; els.statMax.textContent = '--';
      return;
    }
    els.statMin.textContent = formatTemp(stats.min, unit) + '°';
    els.statAvg.textContent = formatTemp(stats.avg, unit) + '°';
    els.statMax.textContent = formatTemp(stats.max, unit) + '°';
  }

  function renderHistory() {
    const history = State.getHistory();
    const list    = els.historyList;
    while (list.firstChild) list.removeChild(list.firstChild);
    if (!history.length) {
      els.historyEmpty.style.display = '';
      list.appendChild(els.historyEmpty);
      els.historyCount.textContent = '0 registros';
      return;
    }
    els.historyEmpty.style.display = 'none';
    history.forEach((record, index) => {
      const tag = tempTag(record.celsius);
      const li = document.createElement('li');
      li.className = 'history-item';
      li.innerHTML = `
        <span class="history-item__index">${index + 1}</span>
        <span class="history-item__temp">${formatTemp(record.celsius, State.getUnit())}°${State.getUnit()}</span>
        <span class="history-item__time">${formatTime(record.timestamp)}</span>
        <span class="history-item__tag ${tag.cls}">${tag.label}</span>
      `;
      list.appendChild(li);
    });
    els.historyCount.textContent = `${history.length} registro${history.length !== 1 ? 's' : ''}`;
  }

  function showAlert(temp) {
    if (!els.alertOverlay) return;
    els.alertMessage.textContent = `Atenção! A água atingiu ${temp.toFixed(1)}°C, ultrapassando o limite configurado de ${State.getLimit()}°C.`;
    els.alertOverlay.style.display = 'flex';
  }

  function drawSparkline() {
    const canvas = els.sparklineCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const history = State.getHistory();
    const W = canvas.offsetWidth || 300;
    const H = 60;
    canvas.width = W * window.devicePixelRatio;
    canvas.height = H * window.devicePixelRatio;
    ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
    ctx.clearRect(0, 0, W, H);

    const points = [...history].reverse().map(r => r.celsius);
    if (points.length < 2) {
      ctx.font = '11px DM Mono, monospace';
      ctx.fillStyle = 'rgba(122,173,202,0.60)';
      ctx.textAlign = 'center';
      ctx.fillText('Aguardando dados...', W / 2, H / 2 + 4);
      return;
    }

    const min = Math.min(...points) - 2;
    const max = Math.max(...points) + 2;
    const rangeY = max - min || 1;
    const xStep = (W - 20) / (points.length - 1);
    const yAt = v => H - 8 - ((v - min) / rangeY) * (H - 16);
    const coords = points.map((v, i) => ({ x: 10 + i * xStep, y: yAt(v) }));

    ctx.beginPath();
    ctx.moveTo(coords[0].x, coords[0].y);
    for (let i = 1; i < coords.length; i++) {
      const cpX = (coords[i - 1].x + coords[i].x) / 2;
      ctx.bezierCurveTo(cpX, coords[i - 1].y, cpX, coords[i].y, coords[i].x, coords[i].y);
    }
    ctx.strokeStyle = '#2BACD6'; ctx.lineWidth = 2; ctx.stroke();
  }

  function updateClock() {
    els.footerTime.textContent = new Date().toLocaleTimeString('pt-BR');
  }

  function renderAll() {
    const latest = State.getLatest();
    renderCurrentTemp(latest ? latest.celsius : null);
    renderStats();
    renderHistory();
    drawSparkline();
    if (els.tempLimitInput) els.tempLimitInput.value = State.getLimit();
  }

  return {
    renderAll, renderCurrentTemp, renderStats,
    renderHistory, drawSparkline, showAlert,
    startClock: () => { updateClock(); setInterval(updateClock, 1000); },
    els
  };
})();

/* ═══════════════════════════════════════════
   MODULE: BLEManager
   Handles Web Bluetooth communication
═══════════════════════════════════════════ */
const BLEManager = (() => {
  const SERVICE_UUID = "4fafc201-1fb5-459e-8fcc-c5c9c331914b";
  const CHARACTERISTIC_UUID = "beb5483e-36e1-4688-b7f5-ea07361b26a8";
  
  let device = null;
  let characteristic = null;

  async function connect() {
    try {
      device = await navigator.bluetooth.requestDevice({
        filters: [{ services: [SERVICE_UUID] }]
      });

      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(SERVICE_UUID);
      characteristic = await service.getCharacteristic(CHARACTERISTIC_UUID);

      await characteristic.startNotifications();
      
      characteristic.addEventListener('characteristicvaluechanged', (event) => {
        const decoder = new TextDecoder('utf-8');
        const rawValue = decoder.decode(event.target.value);
        const celsius = parseFloat(rawValue);
        if (!isNaN(celsius)) State.addReading(celsius);
      });

      return true;
    } catch (error) {
      console.error("Erro BLE:", error);
      return false;
    }
  }

  async function sendLimitToESP32(limit) {
    if (!characteristic) return;
    try {
      const encoder = new TextEncoder();
      const data = encoder.encode(limit.toString());
      await characteristic.writeValue(data);
      console.log("Limite enviado ao ESP32:", limit);
    } catch (e) {
      console.error("Erro ao enviar limite:", e);
    }
  }

  return { connect, sendLimitToESP32 };
})();

/* ═══════════════════════════════════════════
   MODULE: App
   Wires everything together
═══════════════════════════════════════════ */
const App = (() => {
  function handleStateEvent(event) {
    switch (event.type) {
      case 'load':
      case 'clear':
      case 'unit':
        UI.renderAll();
        break;
      case 'add':
        UI.renderCurrentTemp(event.record.celsius);
        UI.renderStats();
        UI.renderHistory();
        UI.drawSparkline();
        // Verifica limite para pop-up
        if (event.record.celsius > State.getLimit()) {
          UI.showAlert(event.record.celsius);
        }
        break;
      case 'limit_updated':
        console.log("Novo limite no State:", event.limit);
        break;
    }
  }

  function bindEvents() {
    const { els } = UI;

    els.btnGenerate.addEventListener('click', async () => {
      els.btnGenerate.disabled = true;
      els.btnGenerate.textContent = 'Pareando...';
      const success = await BLEManager.connect();
      if (success) {
        els.btnGenerate.textContent = 'Sensor Ativo';
        els.btnGenerate.style.background = '#2BACD6';
      } else {
        els.btnGenerate.disabled = false;
        els.btnGenerate.textContent = 'Conectar Sensor';
      }
    });

    els.btnClear.addEventListener('click', () => {
      if (confirm('Limpar todo o histórico?')) State.clearHistory();
    });

    els.btnManual.addEventListener('click', () => {
      const raw = parseFloat(els.manualTemp.value);
      if (!isNaN(raw)) {
        State.addReading(parseFloat(raw.toFixed(1)));
        els.manualTemp.value = '';
      }
    });

    els.btnSetLimit.addEventListener('click', () => {
      const newLimit = parseFloat(els.tempLimitInput.value);
      if (!isNaN(newLimit)) {
        State.setLimit(newLimit);
        BLEManager.sendLimitToESP32(newLimit);
        alert(`Limite de alerta definido para ${newLimit}°C`);
      }
    });

    els.btnCelsius.onclick = () => State.setUnit('C');
    els.btnFahrenheit.onclick = () => State.setUnit('F');
  }

  function init() {
    Bubbles.init('bubbleContainer');
    State.subscribe(handleStateEvent);
    bindEvents();
    UI.startClock();
    State.loadFromStorage();
  }

  return { init };
})();

document.addEventListener('DOMContentLoaded', () => App.init());