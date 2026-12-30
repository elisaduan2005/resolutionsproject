const fill = rgb => ({ type:'pattern', pattern:'solid', fgColor:{ argb:'FF' + rgb } });

// Excel cell fills are rectangular. Transparent edge strips keep text and values editable.
function roundedEdges(book) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 294;
  canvas.height = 16;
  const ctx = canvas.getContext('2d');
  if (!ctx?.roundRect) return null;
  return [0,1].map(bottom => {
    ctx.clearRect(0, 0, 294, 16);
    ctx.fillStyle = 'white';
    ctx.beginPath();
    ctx.rect(0, 0, 294, 16);
    ctx.roundRect(0, bottom ? -32 : 0, 294, 48, 16);
    ctx.fill('evenodd');
    return book.addImage({ base64:canvas.toDataURL('image/png'), extension:'png' });
  });
}

function roundCard(sheet, edges, col, first, last) {
  if (!edges) return;
  for (const bottom of [0,1]) {
    const row = bottom ? last : first;
    const offset = bottom ? (sheet.getRow(row).height - 6) * 12700 : 0;
    sheet.addImage(edges[bottom], {
      tl:{ nativeCol:col-1, nativeColOff:0, nativeRow:row-1, nativeRowOff:offset },
      br:{ nativeCol:col, nativeColOff:0, nativeRow:row-1, nativeRowOff:offset + 6 * 12700 },
      editAs:'twoCell'
    });
  }
}

function calendarSheet(book, report, categories, label, today, edges) {
  const { start, weekly, title, weekdays, days } = report;
  const name = weekly ? 'Week' : start.toLocaleDateString('en', { month:'long', year:'numeric' });
  const sheet = book.addWorksheet(name, {
    properties:{ tabColor:{ argb:'FFA23462' } },
    views:[{ showGridLines:false, zoomScale:85 }],
    pageSetup:{ orientation:'landscape', fitToPage:true, fitToWidth:1, fitToHeight:1 }
  });
  sheet.columns = Array.from({ length:13 }, (_, i) => ({ width:i % 2 ? 1.4 : 21 }));
  function paint(cell, value, background, color, size, align = 'center') {
    cell.value = value;
    cell.fill = fill(background);
    cell.font = { name:'Calibri', size, bold:true, color:{ argb:'FF' + color } };
    cell.alignment = { horizontal:align, vertical:'middle', indent:align === 'left' ? 1 : 0, wrapText:true };
  }
  for (const n of [1,2]) {
    sheet.mergeCells(n,1,n,13);
    sheet.getRow(n).height = n === 1 ? 28 : 46;
    const cell = sheet.getCell(n,1);
    paint(cell, n === 1 ? 'Resolve   ·   ' + label : title, 'FFF4F8', n === 1 ? '952E57' : '36212D', n === 1 ? 11 : 22, 'left');
    if (n === 2) cell.font = { ...cell.font, name:'Georgia', bold:false };
  }
  sheet.getRow(3).height = 9;
  sheet.getRow(4).height = 24;
  weekdays.forEach((day, i) => paint(sheet.getCell(4,2*i+1), day, 'FFFFFF', '816775', 11));
  const slots = Array((start.getDay()+6)%7).fill(null).concat(days);
  let top = 5;
  for (let i = 0; i < slots.length; i += 7) {
    const week = slots.slice(i,i+7);
    const depth = Math.max(weekly ? 5 : 2, ...week.map(item => item?.completed.length || 0));
    sheet.getRow(top).height = 28;
    week.forEach((item, column) => {
      if (!item) return;
      const { day, completed } = item;
      const active = day.toDateString() === today.toDateString();
      const col = 2*column + 1;
      paint(sheet.getCell(top,col), day.getDate(), active ? '982F59' : 'F9EDF2', active ? 'FFFFFF' : '36212D', 13);
      for (let j = 0; j < depth; j++) {
        const goal = completed[j];
        const row = sheet.getRow(top + j + 1);
        const cell = row.getCell(col);
        row.height = Math.max(row.height || 0, 23 * Math.ceil((goal?.title.length || 1)/16));
        if (!goal) cell.fill = fill(active ? 'FFF1F6' : 'FCFAFB');
        else {
          const colors = Object.hasOwn(categories, goal.category) ? categories[goal.category] : categories.Personal;
          paint(cell, '✓  ' + goal.title, colors[1].slice(1).toUpperCase(), '342F43', 11, 'left');
        }
        cell.border = { top:{ style:'medium', color:{ argb:'FFFFFFFF' } } };
      }
    });
    week.forEach((item, column) => {
      if (item) roundCard(sheet, edges, 2*column + 1, top, top + depth);
    });
    top += depth + 2;
    sheet.getRow(top - 1).height = 9;
  }
}

export function progressWorkbook(ExcelJS, reports, categories, label) {
  const book = new ExcelJS.Workbook();
  const today = new Date();
  const edges = roundedEdges(book);
  for (const report of reports) calendarSheet(book, report, categories, label, today, edges);
  const sheet = book.addWorksheet('Check-ins', {
    views: [{ state:'frozen', ySplit:3, showGridLines:false }],
    pageSetup: { fitToPage:true, fitToWidth:1, fitToHeight:0, printTitlesRow:'1:3' }
  });
  sheet.columns = [21, 18, 50, 21].map(width => ({ width }));
  const period = reports.map(report => report.title).join('  ·  ');
  for (const [index, text] of ['Resolve   /   ' + label, period].entries()) {
    const row = sheet.addRow([text]);
    sheet.mergeCells(row.number, 1, row.number, 4);
    const cell = row.getCell(1);
    row.height = index ? 22 * Math.ceil(period.length / 80) : 36;
    cell.font = { name:'Calibri', bold:true, size:index ? 11 : 16, color:{ argb:'FF86234F' } };
    cell.fill = fill('FFF0F5');
    cell.alignment = { vertical:'middle', indent:1, wrapText:true };
  }
  const header = sheet.addRow(['Date','Weekday','Resolution','Category']);
  header.height = 26;
  header.eachCell(cell => {
    cell.fill = fill('942F58');
    cell.font = { bold:true, color:{ argb:'FFFFFFFF' } };
    cell.alignment = { vertical:'middle', indent:1 };
  });
  for (const { days } of reports) {
    for (const { day, completed } of days) {
      for (const goal of completed) {
        const date = new Date(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()));
        const category = Object.hasOwn(categories, goal.category) ? goal.category : 'Personal';
        const row = sheet.addRow([date, day.toLocaleDateString('en', { weekday:'long' }), goal.title, category]);
        row.height = 24 * Math.max(1, Math.ceil(goal.title.length / 40));
        row.getCell(1).numFmt = 'mmm d, yyyy';
        row.eachCell((cell, column) => {
          cell.font = { name:'Calibri', size:11, bold:column === 4, color:{ argb:'FF392D38' } };
          cell.alignment = { vertical:'middle', horizontal:'left', indent:1, wrapText:true };
          cell.fill = fill(column === 4 ? categories[category][1].slice(1).toUpperCase()
            : row.number % 2 ? 'FFF6F9' : 'FFFFFF');
        });
      }
    }
  }
  sheet.autoFilter = 'A3:D' + sheet.rowCount;
  if (sheet.rowCount === 3) sheet.addRow(['No check-ins']);
  return book;
}
