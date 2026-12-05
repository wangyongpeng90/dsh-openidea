/**
 * OpenIDEA plugin for DeepSeek Harness
 * 
 * 职责：
 * 1. 启动 bridge server（若未运行）
 * 2. 以 role=dsh 连接 bridge
 * 3. 注册 openidea.launch 工具（带项目路径启动 openidea）
 * 4. 订阅 dsh.fileSelected / dsh.dirSelected 事件（Phase 1 只打印日志）
 * 
 * 清理：
 * - 所有资源通过 ctx.effect() 注册，插件卸载时自动释放
 */

import type { Context } from '@deepseek-ai/cordis';
import { defineTool } from '@deepseek-ai/dsh-tools';

import { getConfig } from './config.js';
import { BridgeManager } from './bridge-manager.js';
import { BridgeClient } from './bridge-client.js';
import { OpenideaLauncher } from './launcher.js';

/** 插件名（cordis 用于识别） */
export const name = 'openidea';

/** 声明依赖：需要 tools 服务 */
export const inject = ['tools'];

/** 插件入口 */
export function apply(ctx: Context): void {
  const logger = ctx.logger('openidea');
  const config = getConfig();

  logger.info('OpenIDEA plugin loading... config: %o', {
    bridgePort: config.bridgePort,
    autoStartBridge: config.autoStartBridge,
    autoOpenProject: config.autoOpenProject,
    openideaExe: config.openideaExe,
  });

  // ================================================
  // 1. Bridge 管理 + 客户端
  // ================================================
  const bridgeManager = new BridgeManager({
    autoStart: config.autoStartBridge,
    port: config.bridgePort,
  });

  const bridgeClient = new BridgeClient({
    url: bridgeManager.getBridgeUrl(),
    role: 'dsh',
  });

  // 异步启动 bridge + 连接（不阻塞插件加载）
  void (async () => {
    try {
      if (config.autoStartBridge) {
        await bridgeManager.start();
      }
      bridgeClient.connect();
    } catch (e) {
      logger.error('Failed to start bridge: %s', (e as Error).message);
    }
  })();

  // 监听 bridge 事件
  bridgeClient.on('connected', () => logger.info('Bridge connected'));
  bridgeClient.on('disconnected', () => logger.warn('Bridge disconnected'));
  bridgeClient.on('error', (e: Error) => logger.error('Bridge error: %s', e.message));

  // Phase 1：fileSelected / dirSelected 事件只打印日志
  // Phase 2：接 dsh client API 把 @引用 插入会话输入框
  bridgeClient.on('event:dsh.fileSelected', (params) => {
    logger.info('[Phase 1] file selected in openidea: %o', params);
  });
  bridgeClient.on('event:dsh.dirSelected', (params) => {
    logger.info('[Phase 1] dir selected in openidea: %o', params);
  });

  // ================================================
  // 2. OpenIDEA 启动器
  // ================================================
  const launcher = new OpenideaLauncher({
    explicitPath: config.openideaExe !== 'openidea' ? config.openideaExe : undefined,
  });

  // ================================================
  // 3. 注册 openidea.launch 工具
  // ================================================
  ctx.tools.register(
    defineTool({
      name: 'openidea_launch',
      description:
        '在 OpenIDEA（基于 IntelliJ 的开源 IDE）中打开指定项目目录。' +
        '若 OpenIDEA 未在运行则启动它，若已运行则会打开新项目窗口。' +
        '典型用法：当用户说"用 openidea 打开这个项目"或"在 IDE 中打开当前目录"时调用。',
      parameters: {
        projectPath: {
          type: 'string',
          required: true,
          description: '要打开的项目目录绝对路径',
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean' },
            pid: { type: 'number' },
            exePath: { type: 'string' },
            projectPath: { type: 'string' },
            message: { type: 'string' },
          },
        },
        render: (_args, value) => {
          const v = value as { ok: boolean; pid?: number; exePath?: string; projectPath: string; message: string };
          return [{ type: 'text', text: v.message }];
        },
      },
      async execute(args) {
        try {
          // 先通知 bridge 那边的 openidea（Phase 2 会实装）
          if (bridgeClient.isConnected()) {
            try {
              await bridgeClient.send('openidea.openProject', { path: args.projectPath }, 3000);
            } catch {
              // 忽略：Phase 2 才会真正接收
            }
          }

          // 启动 openidea
          const launched = await launcher.launch({
            projectPath: args.projectPath,
          });

          return {
            ok: true,
            pid: launched.pid,
            exePath: launched.exePath,
            projectPath: launched.projectPath,
            message: `已启动 OpenIDEA，项目：${launched.projectPath}（pid=${launched.pid}）`,
          };
        } catch (e) {
          const err = e as Error;
          return {
            ok: false,
            projectPath: args.projectPath,
            message: `启动 OpenIDEA 失败：${err.message}`,
          };
        }
      },
    }),
  );

  logger.info('OpenIDEA plugin ready. Tool openidea_launch registered.');

  // ================================================
  // 4. 清理（插件卸载时）
  // ================================================
  ctx.effect(() => {
    logger.info('OpenIDEA plugin disposing...');
    return () => {
      bridgeClient.disconnect();
      bridgeManager.dispose();
      launcher.dispose();
      logger.info('OpenIDEA plugin disposed');
    };
  });
}
