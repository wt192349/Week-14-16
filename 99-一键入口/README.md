# 一键入口（教师端 / 学生端 / 口令）

这个文件夹不是 D1–D8 里的编号交付物，是给自己上课用的**快捷入口生成器**。放在仓库最底部（`99-` 开头排最后），双击一次就能拿到两个能直接点的地址和当堂课的口令。

## 怎么用（先读这条）

1. **先把仓库整包下载到本机**：GitHub 页面点 Code → Download ZIP，解压到本机文件夹；或 `git clone`。`.cmd` 必须在**本机资源管理器**里双击运行——在 GitHub 网页预览里点开 `.cmd` 只会显示源码，不能执行。

2. 双击 `一键入口.cmd`。它先检查 8787 有没有在跑；没跑就按 `live\server.js` 起后台服务（日志落 `live\run.*.log`），轮询等就绪，再自动找口令换令牌。

3. 生成三个文件（同目录）：

| 文件 | 内容 | 用途 |
| --- | --- | --- |
| `教师端.url` | `http://localhost:8787/?role=teacher` | 双击直达教师端，**不用再输口令** |
| `学生端.url` | `http://127.0.0.1:8787/?role=student` | 双击进学生端，学生填学号 + 姓名 |
| `口令.txt` | 当堂课教师口令 + 生成时间 + 局域网地址 + 注意事项 | 学生问“进不去”时对照 |

4. 想让它顺手把两个页面打开：命令行跑 `powershell -ExecutionPolicy Bypass -File entry.ps1 -Open`。

## 三条要知道的

- **令牌在服务重启后失效**：`教师端.url` 里带的是这次登录的令牌，重启服务后旧链接会退回口令页——重跑一次 `一键入口.cmd` 就刷新了。
- **口令跟着“哪个目录起的服务”走**：在仓库里起服务读仓库的 `teacher-code.txt`，在桌面那份里起服务读桌面的。跨目录会“口令对不上”，脚本这时会让你手输，或用 `-Code 你的口令` 指定。
- **生成物不上传**：`*.url` 与 `口令.txt` 已写进 `.gitignore`（里面有口令和令牌）。仓库里只留 `entry.ps1`、`一键入口.cmd` 和本说明。

## 固定口令（课堂换机不折腾）

起服务前设环境变量，口令固定，优先级高于 `teacher-code.txt`：

```powershell
$env:TEACHER_CODE = "123456"
```

## 脚本格式约定（改脚本时别破坏）

- `.cmd`：纯 ASCII、CRLF 换行。Windows 的 cmd.exe 按 GBK 解析批处理；若把中文写进 `.cmd`，或存成 UTF-8 / LF 换行，命令行会被切碎，报 `'xxx' is not recognized as an internal or external command`。
- `entry.ps1`：UTF-8 **带 BOM**、CRLF 换行，中文消息才不会在 Windows PowerShell 5.1 下变乱码。
