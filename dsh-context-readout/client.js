window.__ModuleLoader__.load({
  id: 'dsh-context-readout',
  factory(require) {
    const React = require('react')
    const { createPortal } = require('react-dom')
    const h = React.createElement

    const NS = 'dsh-context-readout'
    const RADIUS = 5.5
    const CIRCUMFERENCE = 2 * Math.PI * RADIUS

    const DICTS = {
      en: {
        'aria': '{percent} of context used',
        'used': 'of context used',
        'system': 'System prompt',
        'tools': 'Tool definitions',
        'messages': 'Messages',
      },
      zh: {
        'aria': '上下文已用 {percent}',
        'used': '上下文已用',
        'system': '系统提示词',
        'tools': '工具定义',
        'messages': '对话消息',
      },
    }

    const ROWS = [
      { key: 'systemTokens', label: 'system', tint: 'cr-colorSystem' },
      { key: 'toolsTokens', label: 'tools', tint: 'cr-colorTools' },
      { key: 'messageTokens', label: 'messages', tint: 'cr-colorMessages' },
    ]

    const CSS = `
.cr-root{display:inline-flex;flex:none}
.cr-trigger{display:inline-flex;align-items:center;gap:6px;flex:none;padding:1px 8px;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-tertiary);font-family:inherit;font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);font-variant-numeric:tabular-nums;line-height:calc(20px + var(--dsh-content-font-delta-secondary,0px));white-space:nowrap;cursor:pointer}
.cr-trigger[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}
@media (hover:hover){.cr-trigger:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}}
.cr-track{fill:none;stroke:var(--dsw-alias-border-l3);stroke-width:2}
.cr-fill{fill:none;stroke:var(--dsw-alias-label-tertiary);stroke-width:2;stroke-linecap:round}
.cr-panel{position:fixed;z-index:1100;box-sizing:border-box;width:min(264px,calc(100vw - 24px));padding:12px;border:0;border-radius:var(--dsw-radius-lg);background:var(--dsw-specific-menu);backdrop-filter:var(--dsw-menu-backdrop-filter);--dsw-elevation-stroke-color:var(--dsw-alias-border-l1);box-shadow:var(--dsw-elevation-prominent);font-size:12px;line-height:20px;color:var(--dsw-alias-label-secondary);cursor:default;max-width:calc(100vw - 24px);max-height:calc(100dvh - 12px - max(12px,var(--dsh-frame-overlay-top,12px)));overflow-x:hidden;overflow-y:auto;--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2);position-area:none;top:max(12px,var(--dsh-frame-overlay-top,12px));bottom:max(12px,calc(anchor(top) + 8px));left:max(12px,anchor(left));right:12px;position-try-fallbacks:--dsh-readout-window,--dsh-readout-opposite,--dsh-readout-wide-opposite,--dsh-readout-tall,--dsh-readout-viewport;align-self:end;justify-self:start;height:fit-content;min-height:0;margin:0}
.cr-header{display:flex;align-items:center;gap:6px}
.cr-figures{margin-left:auto;font-weight:500;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary)}
.cr-percent{font-weight:500;color:var(--dsw-alias-label-primary)}
.cr-headline{color:var(--dsw-alias-label-tertiary)}
.cr-headline:empty{display:none}
.cr-bar{display:flex;gap:1px;margin:10px 0 12px;height:4px;border-radius:999px;corner-shape:round;background:var(--dsw-alias-interactive-bg-hover);overflow:hidden}
.cr-segment{flex:none;min-width:2px;height:100%;border-radius:1px;background:var(--cr-tint,var(--dsw-alias-label-tertiary))}
.cr-swatch{display:inline-block;margin-right:6px;width:8px;height:8px;border-radius:2px;background:var(--cr-tint);vertical-align:baseline}
.cr-colorSystem{--cr-tint:var(--dsw-alias-chart-system)}
.cr-colorTools{--cr-tint:var(--dsw-alias-chart-tools)}
.cr-colorMessages{--cr-tint:var(--dsw-alias-chart-messages)}
.cr-rows{margin:6px 0 0}
.cr-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:2px 0}
.cr-row dt{color:var(--dsw-alias-label-secondary)}
.cr-row dd{margin:0;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary)}
@position-try --dsh-readout-window{position-area:none;top:max(12px,var(--dsh-frame-overlay-top,12px));bottom:max(12px,calc(anchor(top) + 8px));left:12px;right:12px;margin:0;align-self:safe end;justify-self:safe end}
@position-try --dsh-readout-opposite{top:max(12px,calc(anchor(bottom) + 8px));bottom:12px;align-self:start}
@position-try --dsh-readout-wide-opposite{top:max(12px,calc(anchor(bottom) + 8px));bottom:12px;left:12px;right:12px;align-self:start;justify-self:safe end}
@position-try --dsh-readout-tall{position-area:none;top:max(12px,var(--dsh-frame-overlay-top,12px));bottom:12px;left:max(12px,anchor(left));right:12px;margin:0;align-self:safe start;justify-self:start}
@position-try --dsh-readout-viewport{position-area:none;inset:max(12px,var(--dsh-frame-overlay-top,12px)) 12px 12px;margin:0;align-self:safe start;justify-self:safe end}
[data-composer-dock]>span[style*="--dsh-context-"]{display:none!important}
`

    function compactTokens(value) {
      const scaled = candidate => candidate >= 100
        ? String(Math.round(candidate))
        : String(Math.round(candidate * 10) / 10)
      if (value < 1000) return String(value)
      if (value < 1e6) return `${scaled(value / 1000)}K`
      return `${scaled(value / 1e6)}M`
    }

    function useDismiss(open, rootRef, panelRef, setOpen) {
      React.useEffect(() => {
        if (!open) return
        const closeIfOutside = event => {
          const target = event.target
          if (!(target instanceof Node)) return
          if (rootRef.current?.contains(target) === true) return
          if (panelRef.current?.contains(target) === true) return
          setOpen(false)
        }
        const onKeyDown = event => {
          if (event.key === 'Escape') setOpen(false)
        }
        document.addEventListener('pointerdown', closeIfOutside, true)
        document.addEventListener('click', closeIfOutside, true)
        document.addEventListener('keydown', onKeyDown)
        return () => {
          document.removeEventListener('pointerdown', closeIfOutside, true)
          document.removeEventListener('click', closeIfOutside, true)
          document.removeEventListener('keydown', onKeyDown)
        }
      }, [open, rootRef, panelRef, setOpen])
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, 'en', DICTS.en), 'dsh-context-readout: en')
        ctx.effect(() => ctx.locale.register(NS, 'zh', DICTS.zh), 'dsh-context-readout: zh')
        const t = ctx.locale.bind(NS)

        function Body({ useProjection }) {
          const pressure = useProjection('contextPressure')
          const breakdown = useProjection('contextBreakdown')
          const [open, setOpen] = React.useState(false)
          const rootRef = React.useRef(null)
          const panelRef = React.useRef(null)
          const anchorName = `--dsh-readout-${React.useId().replaceAll(':', '')}`

          const usedTokens = pressure?.projectedTokens ?? pressure?.pressureTokens
          const available = usedTokens !== undefined && pressure?.contextWindow !== undefined

          React.useEffect(() => {
            if (!available && open) setOpen(false)
          }, [available, open])
          useDismiss(open, rootRef, panelRef, setOpen)

          if (!available) return null

          const contextWindow = pressure.contextWindow
          const percent = Math.min(100, Math.round(usedTokens / contextWindow * 100))
          const reading = `${percent}%`
          const figures = `~${compactTokens(usedTokens)} / ${compactTokens(contextWindow)}`
          const aria = t('aria', { percent: reading })
          const [headBefore = '', headAfter = ''] = aria
            .split(reading)
            .map(part => part.trim())

          const total = breakdown === undefined
            ? 0
            : breakdown.systemTokens + breakdown.toolsTokens + breakdown.messageTokens
          const parts = breakdown === undefined || total === 0
            ? [{ key: 'total', tint: undefined, width: percent }]
            : ROWS.map(row => ({ key: row.key, tint: row.tint, width: percent * breakdown[row.key] / total }))
          const segments = parts.filter(part => part.width > 0)

          return h('span', { ref: rootRef, style: { anchorName }, className: 'cr-root' },
            h('style', null, CSS),
            h('button', {
              type: 'button',
              className: 'cr-trigger',
              'aria-label': aria,
              'aria-haspopup': 'dialog',
              'aria-expanded': open,
              title: aria,
              onClick: () => { setOpen(!open) },
            },
              h('svg', { viewBox: '0 0 14 14', width: 14, height: 14, 'aria-hidden': true },
                h('circle', { className: 'cr-track', cx: 7, cy: 7, r: RADIUS }),
                h('circle', {
                  className: 'cr-fill',
                  cx: 7,
                  cy: 7,
                  r: RADIUS,
                  strokeDasharray: `${CIRCUMFERENCE * percent / 100} ${CIRCUMFERENCE}`,
                  transform: 'rotate(-90 7 7)',
                })),
              h('span', null, `${reading} · ${figures}`)),
            open && createPortal(
              h('div', {
                ref: panelRef,
                className: 'cr-panel',
                style: { positionAnchor: anchorName },
                role: 'dialog',
                'aria-label': t('used'),
              },
                h('div', { className: 'cr-header' },
                  h('span', { className: 'cr-headline' }, headBefore),
                  h('span', { className: 'cr-percent' }, reading),
                  h('span', { className: 'cr-headline' }, headAfter),
                  h('span', { className: 'cr-figures' }, figures)),
                h('div', { className: 'cr-bar' },
                  segments.map(segment => h('div', {
                    key: segment.key,
                    className: segment.tint === undefined ? 'cr-segment' : `cr-segment ${segment.tint}`,
                    style: { width: `${segment.width}%` },
                  }))),
                breakdown !== undefined && h('dl', { className: 'cr-rows' },
                  ROWS.map(row => h('div', { key: row.key, className: 'cr-row' },
                    h('dt', null,
                      h('span', { className: `cr-swatch ${row.tint}`, 'aria-hidden': true }),
                      t(row.label)),
                    h('dd', null, `~${compactTokens(breakdown[row.key])}`))))),
              document.body),
          )
        }

        function Readout(props) {
          return typeof props.useProjection === 'function' ? h(Body, props) : null
        }

        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'context-readout',
          order: 30,
        }, Readout))
      },
    }
  },
})

