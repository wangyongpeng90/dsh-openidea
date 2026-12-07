/**
 * OpenIDEA Client Plugin
 *
 * - 在右侧面板的"开始"卡片列表注册 OpenIDEA
 * - 点击卡片 → 右侧面板内 iframe 显示 OpenIDEA
 * - 打开哪个工作区由「当前会话的工作目录」决定，切换会话即切换工作区
 * - 会话行 "O" 按钮保留
 *
 * 关键点（workspace 跟随）：
 *   openidea-server（--web）按「window 标签」隔离工作区：同一个标签第二次连接时，
 *   服务端发现该标签已经打开过项目，会直接沿用旧项目、忽略本次 ?project=。
 *   若所有 iframe 都叫 "main"，B 会话就会看到 A 会话的工作区。
 *   因此这里给每个工作区路径算一个稳定的 window 标签（dsh-ws-<hash>），
 *   一个工作区 = 一个服务端窗口，切换会话即切换到对应工作区的窗口。
 */

window.__ModuleLoader__.load({
  id: 'dsh-openidea',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const KIND = 'openidea';
    const ID = 'dsh-openidea';
    const SERVER_PORT = 18080;
    const BASE_URL = 'http://127.0.0.1:' + SERVER_PORT + '/';

    /**
     * 工作区路径归一化：统一分隔符、去掉尾部分隔符、Windows 下大小写不敏感。
     * @param {string} cwd
     * @returns {string}
     */
    function normalizeWorkspace(cwd) {
      let p = String(cwd).replace(/\\/g, '/').replace(/\/+$/, '');
      if (/^[a-zA-Z]:\//.test(p)) p = p.toLowerCase();
      return p;
    }

    /**
     * 由工作区路径算一个稳定的 window 标签（FNV-1a 双种子 → 16 位十六进制）。
     * 服务端会再过滤一次（只留 [A-Za-z0-9_-]，最长 64）。
     * @param {string} cwd
     * @returns {string}
     */
    function workspaceLabel(cwd) {
      const path = normalizeWorkspace(cwd);
      let a = 0x811c9dc5;
      let b = 0x01000193;
      for (let i = 0; i < path.length; i++) {
        const c = path.charCodeAt(i);
        a = Math.imul(a ^ c, 0x01000193) >>> 0;
        b = Math.imul(b ^ c, 0x85ebca6b) >>> 0;
      }
      const hex = (n) => n.toString(16).padStart(8, '0');
      return 'dsh-ws-' + hex(a) + hex(b);
    }

    /**
     * 当前会话的工作目录：优先「工作目录投影」（agent 切换过目录时以它为准），
     * 其次会话列表行里的 cwd。两者都是响应式的，切换会话/切目录会重渲染。
     * @param {object} props 会话作用域的标准 props
     * @returns {string}
     */
    function useWorkspaceCwd(props) {
      const sessionId = props.sessionId;
      const useSessions = props.useSessions;
      const useProjection = props.useProjection;

      // hook 顺序必须稳定：这两个判断取决于插件组合，运行期不会变。
      const listed = typeof useSessions === 'function'
        ? useSessions((state) => {
          const row = state && state.byId ? state.byId[sessionId] : undefined;
          return row && typeof row.cwd === 'string' ? row.cwd : '';
        })
        : '';

      let projected = '';
      if (typeof useProjection === 'function') {
        try {
          const value = useProjection('workingDirectory');
          if (typeof value === 'string') projected = value;
        } catch (e) {
          // 宿主没登记该投影：退回会话列表的 cwd。
        }
      }

      return projected || listed || '';
    }

    const PLACEHOLDER_STYLE = {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: '100%',
      height: '100%',
      boxSizing: 'border-box',
      padding: '24px',
      fontSize: 12,
      lineHeight: 1.6,
      textAlign: 'center',
      color: 'var(--dsh-text-secondary, #8a8f98)',
      background: 'transparent',
    };

    /** 一个工作区一个 iframe；工作区变了就换 key，整页重载到新工作区的窗口。 */
    function OpenideaBody(props) {
      const cwd = useWorkspaceCwd(props);

      if (!cwd) {
        return h('div', { style: PLACEHOLDER_STYLE }, 'OpenIDEA 正在等待当前会话的工作区…');
      }

      const label = workspaceLabel(cwd);
      const src = BASE_URL + '?window=' + encodeURIComponent(label) + '&project=' + encodeURIComponent(cwd);

      return h('iframe', {
        key: label,
        src,
        style: { width: '100%', height: '100%', border: 'none', background: '#fff' },
        title: 'OpenIDEA — ' + cwd,
        allow: 'clipboard-read; clipboard-write; fullscreen',
      });
    }

    return {
      inject: ['sessions', 'slots', 'locale', 'sidebarRight', 'sidebarRightTabs'],
      apply(ctx) {
        // === 1. locale ===
        try {
          ctx.effect(() => ctx.locale.register('dshOpenidea', {
            zh: { title: 'OpenIDEA', description: '在右侧面板打开 OpenIDEA IDE' },
            en: { title: 'OpenIDEA', description: 'Open OpenIDEA IDE in side panel' },
          }));
        } catch (e) { /* 可选 */ }

        // === 2. 注册 tab 类型（带 guide 卡片）===
        try {
          ctx.effect(() => ctx.sidebarRightTabs.register({
            id: ID,
            kind: KIND,
            priority: 'extension',
            title: () => 'OpenIDEA',
            guide: [{
              id: 'openidea-main',
              order: 50,
              title: () => 'OpenIDEA',
              description: () => '打开 OpenIDEA IDE',
            }],
          }));
          console.log('[dsh-openidea] tab type + guide entry registered');
        } catch (e) {
          console.error('[dsh-openidea] register tab type failed:', e);
        }

        // === 3. 注册 tab body（iframe，按会话工作区切换）===
        try {
          ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => {
            return ctx.slots.register(
              { name: 'sidebar.right.pane.tab', key: ID },
              OpenideaBody,
            );
          }));
          console.log('[dsh-openidea] tab body registered');
        } catch (e) {
          console.error('[dsh-openidea] register tab body failed:', e);
        }

        // === 4. 会话行 "O" 按钮 ===
        try {
          ctx.slots.inject('sidebar.workspaces.session.row.action', () => ctx.slots.register({
            name: 'sidebar.workspaces.session.row.action',
            id: 'dsh-openidea-btn',
            order: 10,
          }, ({ sessionId, displayTitle }) => {
            const onClick = (e) => {
              e.stopPropagation();
              e.preventDefault();

              // 拿 cwd
              let cwd = '';
              try {
                const sessions = ctx.sessions.list.getSnapshot();
                const session = sessions && sessions.byId && sessions.byId[sessionId];
                cwd = (session && session.cwd) || '';
              } catch (err) {
                console.error('[dsh-openidea] read cwd failed:', err);
              }

              // 打开 tab：尽量开在这一行自己的会话上，而不是当前屏幕上的会话
              const right = ctx.sidebarRight;
              try {
                if (right && typeof right.openTabIn === 'function') {
                  right.openTabIn(sessionId, KIND, {});
                  return;
                }
                if (right && typeof right.openTab === 'function') {
                  right.openTab(KIND, {});
                  return;
                }
              } catch (err) {
                console.warn('[dsh-openidea] openTab failed:', err);
              }

              // 兜底：外部打开
              if (cwd) {
                fetch('/openidea/open', {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ path: cwd }),
                }).catch(err => console.error('[dsh-openidea] fallback failed:', err));
              }
            };

            return h('button', {
              type: 'button',
              title: '在 OpenIDEA 中打开：' + (displayTitle || sessionId),
              style: {
                fontSize: 11, padding: '1px 6px', marginRight: 4, cursor: 'pointer',
                background: 'rgba(56,113,225,0.12)', border: '1px solid #3871e1',
                borderRadius: 4, color: '#3871e1', fontWeight: 'bold',
              },
              onClick,
            }, 'O');
          }));
        } catch (e) {
          console.error('[dsh-openidea] register session row action failed:', e);
        }

        console.log('[dsh-openidea] client plugin loaded');
      },
    };
  },
});
