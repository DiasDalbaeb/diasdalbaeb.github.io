/* ============================================================
   ДИАС · ЛИЧНЫЙ АРХИВ — поведение
   Без зависимостей. Деградирует до обычных ссылок на изображения.
   ============================================================ */

(function () {
  'use strict';

  var doc = document;
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- 1. Год в подвале ---------- */

  var yearEl = doc.getElementById('year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  /* ---------- 2. Длинные скриншоты ---------- */

  var TALL_RATIO = 1.5;

  function markTall(img) {
    var item = img.closest('.item');
    if (!item) return;
    var w = img.naturalWidth;
    var h = img.naturalHeight;
    if (!w || !h) return;
    item.classList.toggle('is-tall', h / w > TALL_RATIO);
  }

  Array.prototype.forEach.call(doc.querySelectorAll('.item__media img'), function (img) {
    if (img.complete && img.naturalWidth) {
      markTall(img);
    } else {
      img.addEventListener('load', function () {
        markTall(img);
        scheduleLayout();
      }, { once: true });
    }
  });

  /* ---------- 3. Фильтр ---------- */

  var list = doc.getElementById('registry-list');
  var items = list ? Array.prototype.slice.call(list.querySelectorAll('.item')) : [];
  var filterButtons = Array.prototype.slice.call(doc.querySelectorAll('.filter'));
  var shownCount = doc.getElementById('shown-count');
  var emptyState = doc.getElementById('registry-empty');

  var activeFilter = 'all';

  function visibleItems() {
    return items.filter(function (item) { return !item.hidden; });
  }

  function applyFilter(value) {
    activeFilter = value;

    items.forEach(function (item) {
      item.hidden = value !== 'all' && item.dataset.cat !== value;
    });

    filterButtons.forEach(function (btn) {
      var on = btn.dataset.filter === value;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });

    var count = visibleItems().length;
    if (shownCount) shownCount.textContent = ('0' + count).slice(-2);
    if (emptyState) emptyState.classList.toggle('is-visible', count === 0);
    layout();
  }

  filterButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      applyFilter(btn.dataset.filter);
    });
  });

  /* ---------- 4. Раскладка реестра ---------- */
  /* Полосатая сетка: карточки собираются в ряды, и каждый ряд
     растягивается ровно по ширине контейнера. Кадр занимает всю
     ширину карточки без обрезки, поэтому снимки любых пропорций
     остаются целыми, а края строки всегда совпадают с полями
     страницы. Без JS остаются CSS-колонки из стилей. */

  var registry = list;
  var resizeTimer = null;

  // Минимальное отношение ширины к высоте для кадра в полосатой сетке.
  // Очень длинные скриншоты иначе превращаются в узкую полоску:
  // в сетке показываем верхнюю часть, целиком — в просмотрщике.
  var MIN_RATIO = 0.74;

  function imageRatio(img) {
    var w = parseFloat(img.getAttribute('width'));
    var h = parseFloat(img.getAttribute('height'));
    if (w > 0 && h > 0) return w / h;
    if (img.naturalWidth && img.naturalHeight) return img.naturalWidth / img.naturalHeight;
    return 1;
  }

  function layout() {
    if (!registry) return;

    var W = registry.clientWidth;
    if (!W) return;

    var itemsNow = items.filter(function (item) { return !item.hidden; });
    if (!itemsNow.length) {
      registry.style.height = '';
      return;
    }

    itemsNow.forEach(function (item) {
      item.style.position = '';
      item.style.left = '';
      item.style.top = '';
      item.style.width = '';
    });

    var single = W < 560;

    if (single) {
      registry.classList.remove('is-justified');
      registry.classList.add('is-stacked');
      registry.style.height = '';
      return;
    }

    registry.classList.remove('is-stacked');
    registry.classList.add('is-justified');
    var gap = parseFloat(window.getComputedStyle(registry).columnGap) || 24;
    var target = W >= 1200 ? 320 : W >= 900 ? 290 : 250;

    // Собираем ряды: накапливаем карточки, пока полоса не заполнит ширину.
    var rows = [];
    var row = [];
    var ratioSum = 0;

    var minRow = target * 0.5;
    var minCard = 180;

    itemsNow.forEach(function (item) {
      var img = item.querySelector('img');
      var natural = img ? imageRatio(img) : 1;
      var ratio = Math.max(natural, MIN_RATIO);

      item.classList.toggle('is-cropped', natural < MIN_RATIO - 0.001);
      item.style.setProperty('--card-ratio', String(ratio));

      // Если новый кадр сделает ряд слишком низким (много панорам
      // подряд), закрываем ряд до него — иначе карточки вылезут
      // за правый край.
      if (row.length) {
        var prospective = (W - gap * row.length) / (ratioSum + ratio);

        // Ряд не должен становиться плоским или превращать вертикальный
        // кадр в узкую полоску — тогда закрываем его до этого кадра.
        var tooNarrow = prospective * ratio < minCard;
        var existingNarrow = row.some(function (cell) {
          return prospective * cell.ratio < minCard;
        });

        if (prospective < minRow || tooNarrow || existingNarrow) {
          rows.push({ items: row, ratioSum: ratioSum });
          row = [];
          ratioSum = 0;
        }
      }

      row.push({ item: item, ratio: ratio });
      ratioSum += ratio;

      if (ratioSum * target + gap * (row.length - 1) >= W) {
        rows.push({ items: row, ratioSum: ratioSum });
        row = [];
        ratioSum = 0;
      }
    });

    if (row.length) rows.push({ items: row, ratioSum: ratioSum, last: true });

    function rowHeight(rowObj) {
      var available = W - gap * (rowObj.items.length - 1);
      var h = available / rowObj.ratioSum;
      if (rowObj.items.length === 1) h = Math.min(h, target * 1.6);
      return Math.max(h, 150);
    }

    function deviation(rowObj) {
      return Math.abs(rowHeight(rowObj) - target);
    }

    // Последний ряд почти всегда получается выше остальных. Если это
    // заметно, переносим замыкающую карточку из предыдущего ряда —
    // ряды выравниваются по высоте, а порядок номеров сохраняется.
    for (var pass = 0; pass < 4; pass += 1) {
      var last = rows[rows.length - 1];
      var prev = rows[rows.length - 2];
      if (!last || !prev) break;
      if (last.items.length < 2 || prev.items.length <= 2) break;
      if (rowHeight(last) <= target * 1.15) break;

      var movedCell = prev.items[prev.items.length - 1];
      var nextPrev = {
        items: prev.items.slice(0, -1),
        ratioSum: prev.ratioSum - movedCell.ratio
      };
      var nextLast = {
        items: [movedCell].concat(last.items),
        ratioSum: last.ratioSum + movedCell.ratio,
        last: true
      };

      var before = Math.max(deviation(prev), deviation(last));
      var after = Math.max(deviation(nextPrev), deviation(nextLast));
      if (after >= before - 1) break;

      rows[rows.length - 2] = nextPrev;
      rows[rows.length - 1] = nextLast;
    }

    // Растягиваем каждый ряд до полной ширины.
    var tops = [];
    var top = 0;

    rows.forEach(function (r, rowIndex) {
      var avail = W - gap * (r.items.length - 1);
      var height = avail / r.ratioSum;

      // Одиночную карточку в ряду не растягиваем на всю ширину,
      // иначе она становится непропорционально огромной.
      if (r.items.length === 1) {
        height = Math.min(height, target * 1.6);
      }

      height = Math.max(height, 60);

      var rowWidth = 0;
      var i2;
      for (i2 = 0; i2 < r.items.length; i2 += 1) {
        rowWidth += height * r.items[i2].ratio;
        if (i2) rowWidth += gap;
      }

      // Неполный последний ряд центрируем: ровные поля слева и справа
      // выглядят завершённо, в отличие от одинокой карточки у края.
      var x = 0;
      if (rowWidth < W - 1) {
        x = (W - rowWidth) / 2;
      }

      var rowHeight = 0;

      r.items.forEach(function (cell) {
        var width = height * cell.ratio;
        cell.item.style.position = 'absolute';
        cell.item.style.width = width.toFixed(3) + 'px';
        cell.item.style.left = x.toFixed(3) + 'px';
        cell.item.style.top = top.toFixed(3) + 'px';
        cell.item.style.marginBottom = '0';
        cell.item.classList.toggle('is-narrow', width < 280);
        x += width + gap;
      });

      // высота карточки = высота кадра + подписи; замеряем по факту
      r.items.forEach(function (cell) {
        var h = cell.item.getBoundingClientRect().height;
        if (h > rowHeight) rowHeight = h;
      });

      tops.push(top);
      top += rowHeight + gap;
    });

    registry.style.height = Math.max(0, top - gap) + 'px';
  }

  function scheduleLayout() {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(layout, 60);
  }

  if (registry) {
    layout();

    window.addEventListener('resize', scheduleLayout);
    window.addEventListener('orientationchange', scheduleLayout);
  }

  /* ---------- 4. Просмотрщик ---------- */

  var lb = doc.getElementById('lightbox');
  var lbImg = doc.getElementById('lb-img');
  var lbNo = doc.getElementById('lb-no');
  var lbDate = doc.getElementById('lb-date');
  var lbTitle = doc.getElementById('lb-title');
  var lbMeta = doc.getElementById('lb-meta');
  var lbCounter = doc.getElementById('lb-counter');
  var lbPrev = doc.getElementById('lb-prev');
  var lbNext = doc.getElementById('lb-next');
  var lbClose = doc.getElementById('lb-close');

  var gallery = [];
  var index = 0;
  var lastFocused = null;

  function pad(n) { return ('00' + n).slice(-3); }

  function itemData(item) {
    var img = item.querySelector('img');
    var media = item.querySelector('.item__media');
    var date = item.querySelector('.item__head span:last-child');
    var cat = item.dataset.catLabel || '';
    var dims = img.naturalWidth && img.naturalHeight
      ? img.naturalWidth + ' × ' + img.naturalHeight
      : (img.getAttribute('width') || '') + ' × ' + (img.getAttribute('height') || '');

    return {
      src: media ? media.getAttribute('href') : img.src,
      alt: img ? img.alt : '',
      title: item.querySelector('.item__title') ? item.querySelector('.item__title').textContent : '',
      date: date ? date.textContent : '',
      no: item.dataset.id || '',
      meta: [cat, dims, 'JPG'].filter(Boolean).join(' · ')
    };
  }

  function render() {
    var data = gallery[index];
    if (!data) return;

    lbImg.src = data.src;
    lbImg.alt = data.alt;
    lbNo.textContent = '№ ' + data.no;
    lbDate.textContent = data.date;
    lbTitle.textContent = data.title;
    lbMeta.textContent = data.meta;
    lbCounter.textContent = pad(index + 1) + ' / ' + pad(gallery.length);

    lbPrev.disabled = index === 0;
    lbNext.disabled = index === gallery.length - 1;
  }

  function openLb(position) {
    gallery = visibleItems().map(itemData);
    if (!gallery.length) return;

    index = Math.max(0, Math.min(position, gallery.length - 1));
    lastFocused = doc.activeElement;

    render();
    lb.hidden = false;
    lb.classList.add('is-open');
    doc.body.classList.add('is-locked');
    if (lbClose) lbClose.focus();
  }

  function closeLb() {
    lb.classList.remove('is-open');
    lb.hidden = true;
    doc.body.classList.remove('is-locked');
    lbImg.src = '';
    if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
  }

  function step(delta) {
    var next = index + delta;
    if (next < 0 || next > gallery.length - 1) return;
    index = next;
    render();
  }

  items.forEach(function (item) {
    var media = item.querySelector('.item__media');

    if (media) {
      media.addEventListener('click', function (event) {
        event.preventDefault();
        var position = visibleItems().indexOf(item);
        if (position > -1) openLb(position);
      });
    }

    // Клик по подписи или рамке тоже открывает материал
    item.addEventListener('click', function (event) {
      if (event.target.closest('.item__media')) return;
      if (event.target.closest('a')) return;

      var position = visibleItems().indexOf(item);
      if (position > -1) openLb(position);
    });
  });

  if (lbClose) lbClose.addEventListener('click', closeLb);
  if (lbPrev) lbPrev.addEventListener('click', function () { step(-1); });
  if (lbNext) lbNext.addEventListener('click', function () { step(1); });

  if (lb) {
    lb.addEventListener('click', function (event) {
      if (event.target === lb) closeLb();
    });

    var lbStage = lb.querySelector('.lb__stage');
    if (lbStage) {
      lbStage.addEventListener('click', function (event) {
        if (event.target === lbStage) closeLb();
      });
    }

    /* свайп на мобильных */
    var touchX = null;
    lb.addEventListener('touchstart', function (e) {
      touchX = e.changedTouches[0].clientX;
    }, { passive: true });
    lb.addEventListener('touchend', function (e) {
      if (touchX === null) return;
      var dx = e.changedTouches[0].clientX - touchX;
      if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
      touchX = null;
    }, { passive: true });
  }

  doc.addEventListener('keydown', function (event) {
    if (lb && lb.classList.contains('is-open')) {
      if (event.key === 'Escape') { closeLb(); return; }
      if (event.key === 'ArrowLeft') { event.preventDefault(); step(-1); return; }
      if (event.key === 'ArrowRight') { event.preventDefault(); step(1); return; }
      if (event.key === 'Tab') {
        var focusables = lb.querySelectorAll('button');
        var first = focusables[0];
        var last = focusables[focusables.length - 1];
        if (event.shiftKey && doc.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && doc.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
      return;
    }

    if (event.key === 'Escape' && activeFilter !== 'all') applyFilter('all');
  });

  /* ---------- 5. Догрузка: пересчёт высот после шрифтов ---------- */

  if (doc.fonts && doc.fonts.ready) {
    doc.fonts.ready.then(function () {
      Array.prototype.forEach.call(doc.querySelectorAll('.item__media img'), function (img) {
        if (img.complete) markTall(img);
      });
      layout();
    });
  }
})();
