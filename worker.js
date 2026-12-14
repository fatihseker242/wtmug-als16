// worker.js — İmza eşleştirme motoru
// Skeleton + Dice benzerlik skoru (dolgu/örtme sorunu giderildi)

self.onmessage = function (e) {
  try {
    const { refMatrix, touchSignatures, size, threshold } = e.data;
    const results = [];
    const totalSignatures = touchSignatures.length;

    // ============================================================
    // REFERANS HAZIRLIK
    // ============================================================
    const refBin = new Uint8Array(size * size);
    for (let i = 0; i < size * size; i++) refBin[i] = refMatrix[i] === 1 ? 1 : 0;

    const refSkel = zhangSuenThinning(refBin, size);
    let refTotal = 0;
    for (let i = 0; i < refSkel.length; i++) refTotal += refSkel[i];

    self.postMessage({ type: 'init', refTotal, totalSignatures });

    if (refTotal < 5) {
      for (let i = 0; i < totalSignatures; i++) {
        results.push({
          maxScore: 0, bestScale: 100, bestAngle: 0, bestX: 0, bestY: 0,
          dice: 0, chamfer: 999, refTotal, touchTotal: 0, error: 'Referans çok küçük'
        });
      }
      self.postMessage({ type: 'done', results, verified: false, maxScore: 0 });
      return;
    }

    const refDT = computeDistanceTransform(refSkel, size);
    const cx = size / 2;
    const cy = size / 2;

    // ============================================================
    // HER BİR DOKUNMATİK İMZA
    // ============================================================
    for (let sigIdx = 0; sigIdx < totalSignatures; sigIdx++) {
      const touchRGBA = touchSignatures[sigIdx];

      // Touch binarize (RGBA → 0/1)
      const touchBin = new Uint8Array(size * size);
      for (let i = 0; i < size * size; i++) {
        const a = touchRGBA[i * 4 + 3];
        const r = touchRGBA[i * 4];
        touchBin[i] = (a > 0 && r < 128) ? 1 : 0;
      }

      const touchSkel = zhangSuenThinning(touchBin, size);
      let touchTotal = 0;
      for (let i = 0; i < touchSkel.length; i++) touchTotal += touchSkel[i];

      if (touchTotal < 3) {
        results.push({
          maxScore: 0, bestScale: 100, bestAngle: 0, bestX: 0, bestY: 0,
          dice: 0, chamfer: 999, refTotal, touchTotal, error: 'Boş imza'
        });
        self.postMessage({
          type: 'progress', signatureIndex: sigIdx + 1, totalSignatures,
          currentScale: 100, bestScore: 0, stage: 'done'
        });
        continue;
      }

      // Touch koordinatları (düz dizi: [x0, y0, x1, y1, ...])
      const touchCoords = getInkCoords(touchSkel, size);
      const nTouch = touchCoords.length / 2;

      // ============================================================
      // POZ DENEME (dönüşüm + Dice + Chamfer)
      // ============================================================
      let bestScore = -1, bestDice = 0, bestChamfer = 999;
      let bestScale = 100, bestAngle = 0, bestX = 0, bestY = 0;
      const seen = new Uint8Array(size * size);

      function tryPose(scalePct, angleDeg, tx, ty) {
        const s = scalePct / 100;
        const rad = angleDeg * Math.PI / 180;
        const cosA = Math.cos(rad);
        const sinA = Math.sin(rad);

        let sumChamfer = 0;
        let hits = 0;
        seen.fill(0);

        for (let k = 0; k < nTouch; k++) {
          const ox = touchCoords[k * 2];
          const oy = touchCoords[k * 2 + 1];
          const dx = (ox - cx) * s;
          const dy = (oy - cy) * s;
          const rx = dx * cosA - dy * sinA + cx + tx;
          const ry = dx * sinA + dy * cosA + cy + ty;
          const px = Math.round(rx);
          const py = Math.round(ry);

          if (px < 0 || px >= size || py < 0 || py >= size) {
            sumChamfer += 12;
            continue;
          }
          const idx = py * size + px;
          sumChamfer += refDT[idx];
          if (refSkel[idx] && !seen[idx]) {
            seen[idx] = 1;
            hits++;
          }
        }

        const avgChamfer = sumChamfer / nTouch;
        const dice = (2 * hits) / (refTotal + touchTotal);  // 0..1
        return { dice, chamfer: avgChamfer };
      }

      // ---------- KABA ARAMA ----------
      const coarseScales = [80, 85, 90, 95, 100, 105, 110, 115, 120];
      const coarseAngles = [-30, -25, -20, -15, -10, -5, 0, 5, 10, 15, 20, 25, 30];
      const coarseShifts = [-12, -8, -4, 0, 4, 8, 12];

      for (const sc of coarseScales) {
        for (const ang of coarseAngles) {
          for (const tx of coarseShifts) {
            for (const ty of coarseShifts) {
              const r = tryPose(sc, ang, tx, ty);
              if (r.dice > bestDice) {
                bestDice = r.dice;
                bestChamfer = r.chamfer;
                bestScale = sc;
                bestAngle = ang;
                bestX = tx;
                bestY = ty;
              }
            }
          }
        }
        // Progress: scale başına 1 mesaj (9 toplam)
        self.postMessage({
          type: 'progress', signatureIndex: sigIdx + 1, totalSignatures,
          currentScale: sc, bestScore: bestDice * 100, stage: 'coarse'
        });
      }

      // ---------- İNCE ARAMA ----------
      const fineScales = [-3, -1, 0, 1, 3].map(d => bestScale + d).filter(s => s >= 50 && s <= 150);
      const fineAngles = [-4, -2, 0, 2, 4].map(d => bestAngle + d).filter(a => a >= -45 && a <= 45);
      const fineX = [-2, -1, 0, 1, 2].map(d => bestX + d);
      const fineY = [-2, -1, 0, 1, 2].map(d => bestY + d);

      for (const sc of fineScales) {
        for (const ang of fineAngles) {
          for (const tx of fineX) {
            for (const ty of fineY) {
              const r = tryPose(sc, ang, tx, ty);
              if (r.dice > bestDice) {
                bestDice = r.dice;
                bestChamfer = r.chamfer;
                bestScale = sc;
                bestAngle = ang;
                bestX = tx;
                bestY = ty;
              }
            }
          }
        }
      }

      // ============================================================
      // FİNAL SKOR
      // ============================================================
      let finalScore = bestDice * 100;
      // Kötü hizalama cezası (chamfer yüksekse)
      if (bestChamfer > 3) finalScore = Math.max(0, finalScore - (bestChamfer - 3) * 2);

      results.push({
        maxScore: finalScore, bestScale, bestAngle, bestX, bestY,
        dice: bestDice * 100, chamfer: bestChamfer, refTotal, touchTotal
      });

      self.postMessage({
        type: 'progress', signatureIndex: sigIdx + 1, totalSignatures,
        currentScale: bestScale, bestScore: finalScore, stage: 'done'
      });
    }

    // ============================================================
    // KARAR
    // ============================================================
    const maxScore = Math.max(0, ...results.map(r => r.maxScore));
    const verified = maxScore >= threshold;
    self.postMessage({ type: 'done', results, verified, maxScore });

  } catch (err) {
    self.postMessage({ type: 'error', message: err.message || String(err) });
  }
};

// ============================================================
// ZHANG-SUEN İNCELTME (skeletonization)
// ============================================================
function zhangSuenThinning(bin, size) {
  const img = new Uint8Array(bin);
  let changed = true;
  let iter = 0;
  const maxIter = 15;

  while (changed && iter < maxIter) {
    changed = false;
    iter++;

    // Alt yineleme 1
    const toRemove1 = [];
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        const idx = y * size + x;
        if (!img[idx]) continue;
        const p2 = img[(y - 1) * size +