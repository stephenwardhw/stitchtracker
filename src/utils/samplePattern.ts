/**
 * Generates a crisp, realistic 16-stitch x 16-row Aran Cable & Moss Stitch
 * knitting chart PNG ArrayBuffer so first-time users can immediately test
 * cursors, counters, margin notes, and combined PDF export.
 */
export async function generateSampleChartBuffer(): Promise<ArrayBuffer> {
  const width = 1100;
  const height = 1420;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas context for sample chart');
  }

  // Crisp paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Subtle header rule & title
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 32px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Nordic Braided Cable — Sample Chart', 72, 90);

  ctx.fillStyle = '#475569';
  ctx.font = '500 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('16-stitch repeat · Rows 1–16 worked bottom to top · Right side (RS) odd rows', 72, 126);

  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(72, 148);
  ctx.lineTo(width - 72, 148);
  ctx.stroke();

  // Chart Grid Geometry
  const cols = 16;
  const rows = 16;
  const cellSize = 48;
  const gridW = cols * cellSize;
  const gridH = rows * cellSize;
  const gridX = 160;
  const gridY = 200;

  // Symbol key helpers
  type StitchType = 'k' | 'p' | 'yo' | 'k2tog' | 'c2f_l' | 'c2f_r' | 'c2b_l' | 'c2b_r';

  const getCell = (row1to16: number, col1to16RightToLeft: number): StitchType => {
    const c = col1to16RightToLeft; // 1 = rightmost stitch, 16 = leftmost stitch
    const r = row1to16;

    // Border columns 1,2 and 15,16 = seed/moss stitch
    if (c <= 2 || c >= 15) {
      return (r + c) % 2 === 0 ? 'k' : 'p';
    }
    // Purl channels separating cable panel (cols 3, 4 and 13, 14)
    if (c === 3 || c === 4 || c === 13 || c === 14) {
      if (r % 4 === 0 && (c === 4 || c === 13)) return 'yo';
      if (r % 4 === 0 && (c === 3 || c === 14)) return 'k2tog';
      return r % 2 === 1 ? 'p' : 'k';
    }
    // Center 8-stitch braided cable panel (cols 5..12)
    // Rows 3, 7, 11, 15 alternate 2/2 LC and 2/2 RC
    if (r % 8 === 3) {
      if (c === 5) return 'c2f_r';
      if (c === 6) return 'c2f_l';
      if (c === 11) return 'c2b_r';
      if (c === 12) return 'c2b_l';
    }
    if (r % 8 === 7) {
      if (c === 7) return 'c2b_r';
      if (c === 8) return 'c2b_l';
      if (c === 9) return 'c2f_r';
      if (c === 10) return 'c2f_l';
    }
    return r % 2 === 1 ? 'k' : 'p';
  };

  // Draw cells
  for (let rIdx = 0; rIdx < rows; rIdx++) {
    const rowNum = rows - rIdx; // 16 at top, 1 at bottom
    const y = gridY + rIdx * cellSize;

    // Subtle alternating row shading on wrong-side (even) rows
    if (rowNum % 2 === 0) {
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(gridX, y, gridW, cellSize);
    }

    for (let cIdx = 0; cIdx < cols; cIdx++) {
      const colNum = cols - cIdx; // 16 on left, 1 on right
      const x = gridX + cIdx * cellSize;
      const st = getCell(rowNum, colNum);

      // Cell highlight for cable crossings
      if (st.startsWith('c2')) {
        ctx.fillStyle = '#FEF3C7';
        ctx.fillRect(x + 1, y + 1, cellSize - 2, cellSize - 2);
      }

      // Draw stitch symbol
      ctx.strokeStyle = '#0F172A';
      ctx.fillStyle = '#0F172A';
      ctx.lineWidth = 2;

      const cx = x + cellSize / 2;
      const cy = y + cellSize / 2;

      if (st === 'p') {
        ctx.beginPath();
        ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (st === 'yo') {
        ctx.beginPath();
        ctx.arc(cx, cy, 8.5, 0, Math.PI * 2);
        ctx.stroke();
      } else if (st === 'k2tog') {
        ctx.beginPath();
        ctx.moveTo(x + 13, y + cellSize - 13);
        ctx.lineTo(x + cellSize - 13, y + 13);
        ctx.stroke();
      } else if (st === 'c2f_l') {
        ctx.beginPath();
        ctx.moveTo(x + 10, y + 12);
        ctx.lineTo(x + cellSize - 10, y + cellSize - 12);
        ctx.stroke();
      } else if (st === 'c2f_r') {
        ctx.beginPath();
        ctx.moveTo(x + cellSize - 10, y + 12);
        ctx.lineTo(x + 10, y + cellSize - 12);
        ctx.stroke();
      } else if (st === 'c2b_l') {
        ctx.beginPath();
        ctx.moveTo(x + 10, y + cellSize - 12);
        ctx.lineTo(x + cellSize - 10, y + 12);
        ctx.stroke();
      } else if (st === 'c2b_r') {
        ctx.beginPath();
        ctx.moveTo(x + cellSize - 10, y + cellSize - 12);
        ctx.lineTo(x + 10, y + 12);
        ctx.stroke();
      } else {
        // knit: subtle vertical bar
        ctx.strokeStyle = '#94A3B8';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(cx, y + 13);
        ctx.lineTo(cx, y + cellSize - 13);
        ctx.stroke();
      }
    }
  }

  // Grid lines
  for (let i = 0; i <= cols; i++) {
    const x = gridX + i * cellSize;
    ctx.strokeStyle = i % 4 === 0 ? '#334155' : '#CBD5E1';
    ctx.lineWidth = i % 4 === 0 ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(x, gridY);
    ctx.lineTo(x, gridY + gridH);
    ctx.stroke();
  }
  for (let i = 0; i <= rows; i++) {
    const y = gridY + i * cellSize;
    ctx.strokeStyle = i % 4 === 0 ? '#334155' : '#CBD5E1';
    ctx.lineWidth = i % 4 === 0 ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(gridX, y);
    ctx.lineTo(gridX + gridW, y);
    ctx.stroke();
  }

  // Row numbers on right (odd RS) and left (even WS)
  ctx.font = '600 16px "JetBrains Mono", monospace';
  ctx.textBaseline = 'middle';
  for (let rIdx = 0; rIdx < rows; rIdx++) {
    const rowNum = rows - rIdx;
    const cy = gridY + rIdx * cellSize + cellSize / 2;
    if (rowNum % 2 === 1) {
      ctx.fillStyle = '#0F5C6E';
      ctx.textAlign = 'left';
      ctx.fillText(String(rowNum), gridX + gridW + 16, cy);
    } else {
      ctx.fillStyle = '#64748B';
      ctx.textAlign = 'right';
      ctx.fillText(String(rowNum), gridX - 16, cy);
    }
  }

  // Stitch numbers along bottom (right to left 1..16)
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = '600 15px "JetBrains Mono", monospace';
  for (let cIdx = 0; cIdx < cols; cIdx++) {
    const stNum = cols - cIdx;
    const cx = gridX + cIdx * cellSize + cellSize / 2;
    ctx.fillStyle = '#475569';
    ctx.fillText(String(stNum), cx, gridY + gridH + 14);
  }

  // Legend & Notes Block below chart
  const legendY = gridY + gridH + 74;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Stitch Legend & Construction Notes', 72, legendY);

  const legendItems: Array<{ sym: string; label: string; desc: string }> = [
    { sym: '|', label: 'Knit (RS) / Purl (WS)', desc: 'Work knit on odd rows, purl on even rows' },
    { sym: '•', label: 'Purl (RS) / Knit (WS)', desc: 'Work purl on odd rows, knit on even rows' },
    { sym: 'O', label: 'Yarn Over (YO)', desc: 'Wrap yarn once around right needle' },
    { sym: '/', label: 'K2tog', desc: 'Knit 2 stitches together (right-leaning decrease)' },
    { sym: 'X', label: '2/2 Cable Crossing', desc: 'Slip 2 sts to cable needle, k2, then work from cable needle' },
  ];

  legendItems.forEach((item, idx) => {
    const rowY = legendY + 42 + idx * 42;
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(72, rowY - 22, 32, 32);

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 16px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(item.sym, 88, rowY);

    ctx.textAlign = 'left';
    ctx.font = '600 16px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(item.label, 120, rowY);

    ctx.fillStyle = '#475569';
    ctx.font = '400 15px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(item.desc, 340, rowY);
  });

  // Written summary box at bottom
  const boxY = legendY + 280;
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(72, boxY, width - 144, 130);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(72, boxY, width - 144, 130);

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 16px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Tip: Use the Horizontal & Vertical Cursors', 96, boxY + 38);
  ctx.fillStyle = '#334155';
  ctx.font = '400 15px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('• Drag the amber horizontal band up row-by-row as you knit from Row 1 to Row 16.', 96, boxY + 70);
  ctx.fillText('• Move the sky vertical line across columns 1–16 to track exact cable crossings.', 96, boxY + 98);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('Failed to encode sample chart PNG'));
    }, 'image/png');
  });

  return blob.arrayBuffer();
}
