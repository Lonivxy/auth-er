# Auth-ER Desktop

轻量级桌面版 TOTP 验证器（Windows 可安装）。

## 功能

- `otpauth://` 链接导入
- 二维码导入（摄像头扫码 + 图片识别）
- 外部文件导入（`.json` / `.txt`）
- 备份导出（JSON）
- 实时倒计时与进度条
- 一键复制验证码

## 数据持久化

- 账号数据保存在系统用户目录（Electron `userData/accounts.json`），刷新窗口或重启应用不会丢失。
- 仍保留 `localStorage` 作为兼容回退。

## 开发启动

```bash
npm install
npm run dev
```

## 打包安装程序（Setup）

```bash
npm run dist
```

输出目录：`dist/`

- 安装包：`Auth-ER-Setup-<version>.exe`
- 支持开始菜单和桌面快捷方式
- NSIS 安装流程（可选安装目录）
- 已启用最高压缩，并仅保留 `en-US/zh-CN` Electron 语言包以减小体积

## GitHub 自动发布 Release

已添加工作流：`.github/workflows/release.yml`

- 触发条件：推送标签 `v*`（例如 `v1.0.1`）
- 行为：自动构建 Windows 安装包并创建 GitHub Release，上传 `dist/` 产物

示例：

```bash
git tag v1.0.1
git push origin v1.0.1
```

## 注册表与安装项

- 安装器会写入卸载信息（Windows 安装程序默认行为）
- 额外写入：`HKCU\Software\Auth-ER`
  - `InstallPath`
  - `Version`
  - `RunOnStartup`（默认 `0`）
- 卸载时清理 `HKCU\Software\Auth-ER`

## 协议与文件关联

- 注册 `otpauth://` 协议
- 关联备份扩展名 `.autherbackup`
