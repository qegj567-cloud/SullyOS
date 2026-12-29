/*
 * 【兼容代码】旧浏览器内核的补齐入口，由 scripts/browser-compat-plugin.ts 内联进页面 <head>。
 * 只做检测：标准能力齐全的浏览器到此为止，不下载任何东西；缺任意一项才加载 polyfills.ts 打成的脚本。
 * 说明见 docs/browser-support.md。这里在旧内核上直接运行，不经过转译，只用老语法。
 */
(function () {
  'use strict';
  var signal = window.AbortSignal;
  var canvas = window.CanvasRenderingContext2D;
  var complete = typeof window.structuredClone === 'function'
    && typeof Object.hasOwn === 'function'
    && !!canvas
    && 'roundRect' in canvas.prototype
    && !!signal
    && 'reason' in signal.prototype
    && 'throwIfAborted' in signal.prototype
    && 'timeout' in signal;
  if (complete) return;
  window.__sullyBrowserCompatFailed = function () {
    console.error('[browser-compat] 兼容脚本加载失败，部分功能在此浏览器版本上无法使用');
  };
  // 应用的模块脚本要等页面解析完才执行。用 document.write 插入的脚本会挡住解析，保证补齐先完成；
  // createElement 插入的脚本没有这个先后保证。只有旧内核会走到这里。
  document.write('<script src="' + document.currentScript.getAttribute('data-polyfills')
    + '" onerror="__sullyBrowserCompatFailed()"><\/script>');
})();
