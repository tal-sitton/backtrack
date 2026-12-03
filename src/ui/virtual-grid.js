// Fixed-cell virtual grid. visibleRange is pure; createVirtualGrid owns the DOM.

export function visibleRange({ scrollTop, viewportHeight, rowHeight, columns, count, overscanRows }) {
  if (count <= 0) return { start: 0, end: 0 };
  const firstRow = Math.max(0, Math.floor(scrollTop / rowHeight) - overscanRows);
  const lastRow = Math.ceil((scrollTop + viewportHeight) / rowHeight) + overscanRows;
  return { start: Math.min(count, firstRow * columns), end: Math.min(count, lastRow * columns) };
}

// renderCell(index, cellEl) is called whenever a cell is (re)built for a visible index.
// Returns { refresh(), destroy() }; refresh() re-renders visible cells with current data.
export function createVirtualGrid(container, { cellWidth: initialW, cellHeight: initialH, overscanRows = 2, getCount, renderCell }) {
  const spacer = document.createElement('div');
  spacer.className = 'grid-spacer';
  container.appendChild(spacer);
  let cellWidth = initialW;
  let cellHeight = initialH;
  let columns = 1;

  function layout() {
    columns = Math.max(1, Math.floor(container.clientWidth / cellWidth));
    const rows = Math.ceil(getCount() / columns);
    spacer.style.height = `${rows * cellHeight}px`;
  }

  function render() {
    const { start, end } = visibleRange({
      scrollTop: container.scrollTop, viewportHeight: container.clientHeight,
      rowHeight: cellHeight, columns, count: getCount(), overscanRows,
    });
    spacer.textContent = '';
    for (let i = start; i < end; i++) {
      const cell = document.createElement('div');
      cell.className = 'grid-cell';
      cell.style.cssText = `position:absolute;width:${cellWidth}px;height:${cellHeight}px;` +
        `left:${(i % columns) * cellWidth}px;top:${Math.floor(i / columns) * cellHeight}px`;
      renderCell(i, cell);
      spacer.appendChild(cell);
    }
  }

  const refresh = () => { layout(); render(); };
  const onScroll = () => render();
  container.addEventListener('scroll', onScroll);
  const ro = new ResizeObserver(refresh);
  ro.observe(container);
  refresh();

  return {
    refresh,
    metrics: () => ({ columns, cellWidth, cellHeight }),
    // Changes the cell size and re-lays out; the caller fixes scrollTop afterwards.
    setCellSize(w, h) { cellWidth = w; cellHeight = h; refresh(); },
    scrollToTop() { container.scrollTop = 0; },
    destroy() { container.removeEventListener('scroll', onScroll); ro.disconnect(); spacer.remove(); },
  };
}
