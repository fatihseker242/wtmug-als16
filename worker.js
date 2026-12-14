// AŞAMA 4: ANALİZ — RAF ile throttle
let rafPending = false;
let lastProgress = null;

function startAnalysis() {
  saveCurrentSignature();
  goToStage(4);

  const worker = new Worker('./worker.js');

  worker.onmessage = function (e) {
    const d = e.data;

    if (d.type === 'progress') {
      lastProgress = d;
      if (!rafPending) {
        rafPending = true;
        requestAnimationFrame(() => {
          rafPending = false;
          if (!lastProgress) return;
          document.getElementById('progressBar').style.width = lastProgress.overallPercent + '%';
          document.getElementById('currentSig').textContent = lastProgress.sigIdx || 0;
          document.getElementById('overallPct').textContent = Math.round(lastProgress.overallPercent);
        });
      }
    } else if (d.type === 'done') {
      showResults(d.results, d.verified, d.maxScore, config.threshold, d.error);
      worker.terminate();
    } else if (d.type === 'error') {
      document.getElementById('statusText').textContent = 'Hata: ' + d.message;
      worker.terminate();
    }
  };

  worker.postMessage({
    refMatrix: Array.from(refMatrix),
    touchSignatures: touchSignatures.map(s => Array.from(s)),
    size: MATRIX_SIZE,
    threshold: config.threshold
  });
}

function showResults(results, verified, maxScore, threshold, error) {
  document.getElementById('analysisUI').classList.add('hidden');
  document.getElementById('resultsUI').classList.remove('hidden');

  const resEl = document.getElementById('finalResult');
  if (error) {
    resEl.className = 'not-verified';
    resEl.textContent = 'HATA: ' + error;
    return;
  }

  if (verified) {
    resEl.className = 'verified';
    resEl.textContent = `✓ İMZA SAHİBİ DOĞRULANDI (En yüksek: ${maxScore.toFixed(1)}%)`;
  } else {
    resEl.className = 'not-verified';
    resEl.textContent = `✗ İMZA DOĞRULANMADI (En yüksek: ${maxScore.toFixed(1)}% · Eşik: ${threshold}%)`;
  }

  const list = document.getElementById('resultsList');
  list.innerHTML = '';

  results.forEach((res, idx) => {
    const card = document.createElement('div');
    card.className = 'result-card';
    const ok = res.maxScore >= threshold;
    const b = res.breakdown || {};

    card.innerHTML = `
      <h3 style="margin:5px 0;">İmza ${idx + 1}
        <span style="color:${ok ? 'var(--success)' : 'var(--danger)'}; font-size:1rem;">
          ${res.maxScore.toFixed(1)}%
        </span>
      </h3>
      ${res.note ? `<p style="color:var(--danger);font-size:0.85rem;">${res.note}</p>` : ''}
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:4px; font-size:0.82rem; text-align:left; padding:8px; background:#f8f8f8; border-radius:4px;">
        <div>Dice: <b>${(b.dice||0).toFixed(1)}%</b></div>
        <div>Hu: <b>${(b.hu||0).toFixed(1)}%</b></div>
        <div>Grid: <b>${(b.grid||0).toFixed(1)}%</b></div>
        <div>Yön: <b>${(b.orient||0).toFixed(1)}%</b></div>
        <div>Oran: <b>${(b.aspect||0).toFixed(1)}%</b></div>
        <div>Yoğunluk: <b>${(b.density||0).toFixed(1)}%</b></div>
      </div>
      <p style="font-size:0.78rem;color:#666;margin:6px 0;">
        Hizalama: Ölçek %${res.bestScale}, Açı ${res.bestAngle}°, X: ${res.bestX}, Y: ${res.bestY}
      </p>
      <div class="circle-frame" style="width:130px; height:130px; margin:8px auto; border-width:2px;">
        <canvas id="preview_${idx}" width="130" height="130"></canvas>
      </div>
    `;
    list.appendChild(card);
    setTimeout(() => drawPreview(idx, res), 60);
  });
}