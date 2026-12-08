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

      // [261207-6jwc4v] 顺序很关键：**先用自己的 cwd**。
      //
      // 会话列表行里的 cwd 是按 sessionId 精确取出来的，切会话必然跟着变；
      // 而 workingDirectory 投影在会话刚挂载、或从别的会话切过来的一瞬间，
      // 可能还留着上一次的值（投影是异步推送的）。如果让它优先，
      // 就会出现"打开 xxxx-dou-bao 的 OpenIDEA，里面却是上一个项目的 V4.8.2"。
      //
      // 投影只在会话自己没记 cwd 时兜底（agent 中途切过目录的场景它更准）。
      return listed || projected || '';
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

      // 标签由工作区路径唯一确定：同一工作区重开仍是同一个标签，
      // 于是 IDE 复用已打开的项目（保住索引与语言服务），换工作区则是新窗口。
      const label = workspaceLabel(cwd);
      const src = BASE_URL + '?window=' + encodeURIComponent(label) + '&project=' + encodeURIComponent(cwd);

      // [261207-6jwc4v] 诊断：确认 iframe 拿到的确实是"当前会话"的工作区。
      // 如果 sessionId 是旧的（tab 复用时），src 会指向上一个项目的目录。
      console.log('[dsh-openidea] render iframe ' + JSON.stringify({
        sessionId: props.sessionId,
        cwd,
        label,
      }));

      return h('iframe', {
        key: label,
        src,
        style: { width: '100%', height: '100%', border: 'none', background: '#fff' },
        title: 'OpenIDEA — ' + cwd,
        allow: 'clipboard-read; clipboard-write; fullscreen',
      });
    }

    return {
      // [261207-6jwc4v] inputTriggers 必须在这里声明：cordis 的注入服务没声明就直接访问会抛
      // "cannot get property X without inject"。它是插入引用 chip 的入口。
      // [261207-6jwc4v] conversation 提供 input.for(actx)（插入 chip 的入口）；
      // inputTriggers 负责 @ 触发的候选。两者都要在 inject 里声明，否则 cordis 访问即抛错。
      inject: [
        'sessions', 'slots', 'locale', 'sidebarRight', 'sidebarRightTabs',
        'conversation', 'inputTriggers',
      ],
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

        // === 3.5 引用投递：轮询 host 的待办，把 IDE 右键的路径插进输入框 ===
        // [261207-6jwc4v] 链路：IDE 插件 -> bridge -> dsh 插件 host -> 这里 -> 输入框。
        // 见 docs/requirements/261207-6jwc4v-openidea-cite-to-dsh.md
        try {
          const POLL_MS = 700;

          /** 归一化路径，用于算相对路径与去重展示。 */
          const normalize = (p) => String(p).replace(/\\/g, '/').replace(/\/+$/, '');

          /**
           * 把绝对路径转成相对会话工作区的路径；不在工作区内则保留绝对路径。
           * 与 dsh 原生 @ 的 fileAddressFor 规则一致。
           */
          const toReferencePath = (cwd, absPath) => {
            const target = normalize(absPath);
            const root = cwd ? normalize(cwd) : '';
            if (!root) return absPath;
            const lowerTarget = target.toLowerCase();
            const lowerRoot = root.toLowerCase();
            if (lowerTarget === lowerRoot) return '.';
            if (lowerTarget.startsWith(lowerRoot + '/')) return target.slice(root.length + 1);
            return target;
          };

          /** 显示名：路径的最后一段。 */
          const baseName = (p) => {
            const norm = normalize(p);
            const i = norm.lastIndexOf('/');
            return i < 0 ? norm : norm.slice(i + 1) || norm;
          };

          /** 当前屏幕会话的 id 与工作目录。 */
          const currentSession = () => {
            let sessionId;
            try {
              sessionId = ctx.sidebarRight.mounted.getSnapshot();
            } catch (e) {
              return undefined;
            }
            if (!sessionId) return undefined;
            let cwd = '';
            try {
              const sessions = ctx.sessions.list.getSnapshot();
              const row = sessions && sessions.byId ? sessions.byId[sessionId] : undefined;
              cwd = (row && row.cwd) || '';
            } catch (e) { /* 工作目录拿不到就按绝对路径处理 */ }
            return { sessionId, cwd };
          };

          /**
           * 插入一条引用。
           *
           * [261207-6jwc4v] 关键：dsh 的 insertReference 会做 revision CAS
           * （facade.ts: `if (span.draftRev !== this.rev) return false`），
           * 所以 span 必须来自 `actions.captureInsertion()` —— 它返回当前光标位置
           * 与真实 draftRev。自己拼 { start:0, end:0, draftRev:0 } 会被静默拒绝。
           *
           * 另外 chip 后面自动补空格也由 dsh 负责（runtime.ts 的 tail 规则），
           * 这里不需要手动加，否则会出双空格。
           */
          /**
           * 按 dsh 原生 @ 的语法构造引用文本（file-reference/grammar.ts 的
           * `formatFileMention`）：
           *   - 目录结尾补一个 `/`；
           *   - 默认形如 `@path`，含空白/引号/控制字符时用 `@"path"`
           *     （目录只开引号不闭合，方便继续补全下一层）；
           *   - `ref` 和 `clipboardText` 都必须带这个 `@`，否则 chip 只是
           *     一段普通文本，发送时不会被识别成引用。
           *
           * [261207-6jwc4v] 之前漏了 `@` 前缀，表现是 chip 显示了但语义不对
           * （原生是 `@dsh-plugin/…`，我们只有 `dsh-plugin/…`）。
           */
          const formatMention = (path, isDirectory) => {
            const withSlash = isDirectory ? path + '/' : path;
            // 原生拒绝对含引号或控制字符的路径做引用；这里保持一致，退回普通文本。
            if (/[\u0000-\u001f\u007f-\u009f"]/u.test(withSlash)) return undefined;
            const needsQuote = /\s/u.test(withSlash);
            if (!needsQuote) return '@' + withSlash;
            return isDirectory ? '@"' + withSlash : '@"' + withSlash + '"';
          };

          const insertReference = (target, entry) => {
            const refPath = toReferencePath(target.cwd, entry.path);
            const isDirectory = entry.kind === 'directory';
            const mention = formatMention(refPath, isDirectory);
            if (mention === undefined) {
              console.warn('[dsh-openidea] insert: path not representable as a mention', refPath);
              return false;
            }
            const label = baseName(entry.path) + (isDirectory ? '/' : '');
            const actx = ctx.sessions.scope(target.sessionId);
            // [261207-6jwc4v] 诊断：插入这条链每一步都可能静默失败（scope 拿不到、
            // inputTriggers 没注入、captureInsertion 抛错、bail 返回 false），
            // 先把它逐段打出来，定位卡在哪。
            if (!actx) { console.warn('[dsh-openidea] insert: no actx for', target.sessionId); return false; }
            // 每插一个都重新取 span：上一枚 chip 已经改变过草稿，旧 rev 会失效。
            //
            // [261207-6jwc4v] 正确的取法：`ctx.conversation.input.for(actx)` 返回 SessionInput，
            // 它的 `actions.captureInsertion()` 给出 { start, end, draftRev }（当前光标 + 真实修订号）。
            // 三个容易踩错的点：
            //   1. 服务名是 `conversation`，不是 `uiConversation`（后者没有 input）；
            //   2. `inputTriggers.sessionOf()` 返回 InputTriggerController，没有 captureInsertion；
            //   3. 两个服务都必须在 inject 里声明，否则访问即抛错。
            let span;
            try {
              const resolver = ctx.conversation && ctx.conversation.input;
              if (!resolver) { console.warn('[dsh-openidea] insert: conversation.input missing'); return false; }
              const input = resolver.for(actx);
              span = input.actions.captureInsertion();
            } catch (e) {
              console.warn('[dsh-openidea] insert: captureInsertion failed', e);
              return false;
            }
            try {
              const applied = actx.bail(actx, 'slash/input-insert-reference', {
                reference: {
                  source: 'reference',
                  // [261207-6jwc4v] ref 与 clipboardText 都要带 @ 前缀（原生同款）。
                  ref: mention,
                  label,
                  appearance: isDirectory ? 'folder' : 'file',
                  clipboardText: mention,
                },
                span,
              });
              if (applied !== true) {
                console.warn('[dsh-openidea] insert: bail returned', applied, 'span=', JSON.stringify(span), 'ref=', refPath);
                return false;
              }
              return true;
            } catch (e) {
              console.error('[dsh-openidea] insert reference threw:', e);
              return false;
            }
          };

          /** 取一次待办并插入。 */
          const flushOnce = async () => {
            const target = currentSession();
            if (!target) return;
            let payload;
            try {
              const response = await fetch('/openidea/cite/pending', { headers: { accept: 'application/json' } });
              if (!response.ok) return;
              payload = await response.json();
            } catch (e) {
              return; // host 还没准备好，下一轮再试
            }
            const requests = (payload && payload.requests) || [];
            for (const request of requests) {
              for (const entry of request.entries || []) {
                insertReference(target, entry);
              }
            }
          };

          let timer = null;
          const start = () => {
            if (timer !== null) return;
            timer = setInterval(() => { void flushOnce(); }, POLL_MS);
          };
          start();
          ctx.effect(() => () => {
            if (timer !== null) { clearInterval(timer); timer = null; }
          });
          console.log('[dsh-openidea] cite polling started');
        } catch (e) {
          console.error('[dsh-openidea] start cite polling failed:', e);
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

              // 打开 tab：开在当前屏幕的会话上（侧边栏的布局是按会话存储的，
              // 未挂载过的会话还没有可写的布局），tab body 会自己取该会话的工作区。
              const right = ctx.sidebarRight;
              try {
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
