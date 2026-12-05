/**
 * OpenIDEA Client Plugin
 * 
 * 在 session 行右侧加一个小图标 "O"，点击后启动 OpenIDEA 打开该 session 的工作目录。
 * 
 * 调用链：
 *   用户点击 → 从 ctx.sessions 拿 sessionId 对应的 cwd → POST /openidea/open
 */

window.__ModuleLoader__.load({
  id: 'dsh-openidea',
  factory(require) {
    const React = require('react');

    return {
      inject: ['sessions', 'slots', 'locale'],
      apply(ctx) {
        // 注册 locale（可选）
        try {
          ctx.effect(() => ctx.locale.register('dshOpenidea', {
            zh: { title: '在 OpenIDEA 中打开' },
            en: { title: 'Open in OpenIDEA' },
          }));
        } catch (e) { /* locale 可选 */ }

        // 注册 session 行按钮
        try {
          ctx.slots.inject('sidebar.workspaces.session.row.action', () => ctx.slots.register({
            name: 'sidebar.workspaces.session.row.action',
            id: 'dsh-openidea-btn',
            order: 10,
          }, ({ sessionId, displayTitle }) => {
            const onClick = async (e) => {
              e.stopPropagation();
              e.preventDefault();

              // 从 sessions store 拿 cwd
              let cwd = null;
              try {
                const sessions = ctx.sessions.list.getSnapshot();
                const session = sessions?.byId?.[sessionId];
                cwd = session?.cwd || null;
              } catch (err) {
                console.error('[dsh-openidea] failed to read session cwd:', err);
              }

              if (!cwd) {
                console.warn('[dsh-openidea] no cwd for session', sessionId);
                return;
              }

              // POST 到 host 路由
              try {
                const response = await fetch('/openidea/open', {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ path: cwd }),
                });
                const result = await response.json();
                if (!response.ok) {
                  console.error('[dsh-openidea] launch failed:', result);
                } else {
                  console.log('[dsh-openidea] launched OpenIDEA (pid=' + result.pid + ')');
                }
              } catch (err) {
                console.error('[dsh-openidea] request failed:', err);
              }
            };

            return React.createElement('button', {
              type: 'button',
              title: '在 OpenIDEA 中打开：' + (displayTitle || sessionId),
              style: {
                fontSize: 11,
                padding: '1px 6px',
                marginRight: 4,
                cursor: 'pointer',
                background: 'rgba(56,113,225,0.12)',
                border: '1px solid #3871e1',
                borderRadius: 4,
                color: '#3871e1',
                fontWeight: 'bold',
              },
              onClick,
            }, 'O');
          }));
          console.log('[dsh-openidea] client plugin loaded, session row action registered');
        } catch (e) {
          console.error('[dsh-openidea] failed to register slot:', e);
        }
      },
    };
  },
});
