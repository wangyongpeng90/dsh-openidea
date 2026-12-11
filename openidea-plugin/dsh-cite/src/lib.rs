//! [261207-6jwc4v] dsh-cite 插件 —— 把 OpenIDEA 右键选中的路径送进 dsh 对话。
//!
//! 链路的完整说明见 docs/requirements/261207-6jwc4v-openidea-cite-to-dsh.md。
//!
//! 关键事实（已核实，别再改成"每窗口一条连接"）：
//!   - 插件在整个 IDE 进程里只有一个实例，与标签页数量无关。
//!   - WebSocket 连接不随项目关闭而断（宿主侧 project 参数仅用于权限，未参与生命周期），
//!     所以整个进程共用一条连接就够，项目信息随每条消息发出去。

use std::sync::{Mutex, OnceLock};

use openidea_plugin::host::{WebSocket, WebSocketRequest};
use openidea_plugin::{
    Error, FileKind, Invocation, NotificationLevel, Plugin, Project, host as plugin_host, register_plugin,
};
use serde_json::json;

/// bridge 的默认地址；可用 DSH_BRIDGE_URL 覆盖，方便调试与多实例并存。
const DEFAULT_BRIDGE: &str = "ws://127.0.0.1:3081";

/// 进程内唯一的那条连接。
///
/// [261207-6jwc4v] 有意不按项目拆：宿主侧 project 参数只用于权限检查，
/// 关标签页/关项目都不会断开它，所以整进程一条最省资源，
/// 也避免每开一个标签页就多一条连接（上限只有 8 条）。
static SOCKET: OnceLock<Mutex<Option<WebSocket>>> = OnceLock::new();

/// dsh-cite 插件实例。
#[derive(Default)]
pub struct DshCite;

/// 连接地址：总是带 role 查询参数，bridge 据此区分 dsh 侧与 IDE 侧。
///
/// [261207-6jwc4v] 必须显式补齐 path 的斜杠。`ws://host:port` 直接接 `?role=…`
/// 会让握手请求行变成 `GET ?role=… HTTP/1.1`，bridge 的 ws 库回 400 Bad Request。
/// 实测：`GET /?role=openidea` → 101，`GET ?role=openidea` → 400。
fn bridge_url() -> String {
    let mut base = std::env::var("DSH_BRIDGE_URL").unwrap_or_else(|_| DEFAULT_BRIDGE.to_owned());
    base = base.trim_end_matches('/').to_owned();
    // 有 scheme 且 scheme 之后没有路径时，补一个根路径。
    if let Some(after) = base.find("://").map(|i| &base[i + 3..])
        && !after.contains('/') {
        return format!("{base}/?role=openidea");
    }
    let sep = if base.contains('?') { '&' } else { '?' };
    format!("{base}{sep}role=openidea")
}

/// 取（必要时建立）那条常驻连接并执行 `f`。
fn with_socket<T>(project: &Project, f: impl FnOnce(&WebSocket) -> Result<T, Error>) -> Result<T, Error> {
    let cell = SOCKET.get_or_init(|| Mutex::new(None));
    let mut guard = cell
        .lock()
        .map_err(|_| Error::Failed("dsh-cite: socket lock poisoned".into()))?;
    if guard.is_none() {
        let request = WebSocketRequest {
            url: bridge_url(),
            headers: Vec::new(),
            subprotocol: String::new(),
        };
        *guard = Some(WebSocket::connect(project, &request)?);
    }
    let conn = guard.as_ref().expect("刚刚填充过");
    f(conn)
}

/// 把一次引用请求发出去；连不上时重建连接再试一次（bridge 可能晚于 IDE 起来）。
fn send_cite(project: &Project, payload: &serde_json::Value) -> Result<(), Error> {
    let text = payload.to_string().into_bytes();
    match with_socket(project, |conn| conn.send(&text)) {
        Ok(()) => Ok(()),
        Err(first) => {
            // 丢掉可能已死的连接（Drop 会关闭它），重建后重试一次。
            if let Ok(mut guard) = SOCKET.get_or_init(|| Mutex::new(None)).lock() {
                guard.take();
            }
            match with_socket(project, |conn| conn.send(&text)) {
                Ok(()) => Ok(()),
                Err(_) => Err(first),
            }
        }
    }
}

/// 判定一个路径是文件还是目录；判定失败按文件处理（仍可插入，只是图标可能不准）。
fn kind_of(project: &Project, path: &str) -> &'static str {
    match project.stat(path) {
        Ok(stat) if matches!(stat.kind, FileKind::Directory) => "directory",
        _ => "file",
    }
}

/// 给窗口发一条轻提示。失败不影响主流程：提示只是锦上添花。
fn notify(level: NotificationLevel, message: &str) {
    let _ = plugin_host::notify(level, message, "");
}

impl Plugin for DshCite {
    fn run_command(&mut self, id: &str, ctx: &Invocation, _arg: Option<&str>) -> Result<Option<String>, Error> {
        if id != "cite" {
            return Err(Error::Invalid(format!("unknown command {id:?}")));
        }

        // [261207-6jwc4v] selected-paths() 就是菜单上下文里的路径数组（文件树多选天然支持）。
        let paths = ctx.selected_paths();
        if paths.is_empty() {
            return Err(Error::Invalid("没有选中任何文件或目录".into()));
        }

        let project = ctx.project().ok_or_else(|| Error::Invalid("请先打开一个项目".into()))?;
        let root = project.root()?;

        let entries: Vec<_> =
            paths.iter().map(|path| json!({ "path": path, "kind": kind_of(&project, path) })).collect();
        let payload = json!({
            "method": "dsh.fileSelected",
            "params": { "project": root, "paths": entries },
        });

        match send_cite(&project, &payload) {
            Ok(()) => {
                // [261207-6jwc4v] 成功给一次轻提示：用户视线还在 IDE 里，
                // 没有反馈会让他重复点击（而重复引用是允许的，会插出一堆重复 chip）。
                notify(
                    NotificationLevel::Info,
                    &if entries.len() == 1 {
                        "已引用 1 个路径到 dsh".to_owned()
                    } else {
                        format!("已引用 {} 个路径到 dsh", entries.len())
                    },
                );
                Ok(None)
            }
            Err(e) => {
                notify(NotificationLevel::Error, &format!("引用到 dsh 失败：{e}"));
                Err(e)
            }
        }
    }
}

register_plugin!(DshCite);

#[cfg(test)]
mod tests {
    use super::*;
    use openidea_plugin::mock::MockHost;

    #[test]
    fn bridge_url_adds_the_role_query_with_a_path_slash() {
        // 没有斜杠时 bridge 回 400，这个断言锁住行为。
        assert_eq!(bridge_url(), "ws://127.0.0.1:3081/?role=openidea");
    }

    #[test]
    fn unknown_command_is_rejected() {
        let mock = MockHost::install();
        let mut plugin = DshCite;
        assert!(plugin.run_command("nope", &mock.invocation(), None).is_err());
    }

    #[test]
    fn empty_selection_is_reported() {
        let mock = MockHost::install();
        let mut plugin = DshCite;
        assert!(plugin.run_command("cite", &mock.invocation(), None).is_err());
    }
}
