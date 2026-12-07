type Props = {
  onClose: () => void;
};

export function HelpModal({ onClose }: Props) {
  return (
    <div className="modal-mask" onClick={onClose}>
      <div
        className="modal help-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <h3>青枝 · 全部操作说明</h3>
        <div className="help-body">
          <h4>欢迎页</h4>
          <ul>
            <li>打开文件夹：打开本地项目；非仓库时可初始化（默认分支 main）。</li>
            <li>克隆：填写地址后可选分支 / 浅克隆深度，再选空文件夹克隆并打开。</li>
            <li>最近打开：再开仓库；× 移除单项；可清空 / 清理失效路径。</li>
          </ul>
          <h4>工具栏</h4>
          <ul>
            <li>打开 / 刷新：换项目或重新读取状态（F5、Ctrl+R）。</li>
            <li>关于：在设置 → 关于中查看版本、检查更新、下载安装。</li>
            <li>下方「Release」页：管理 GitHub Release 附件（上传/删除安装包）。</li>
            <li>克隆 · 拉取 · 推送：三个独立按钮，避免挤在一组。</li>
            <li>拉取 ▾：合并 / 变基拉取，以及「仅获取」（不改本地）；Ctrl+Shift+L。</li>
            <li>推送 ▾：推送到指定远程 / 同步另一平台 / 强制推送；Ctrl+Shift+P。</li>
            <li>同步方式：设置里可选「应用内同步」或「GitHub Actions 双向镜像」。</li>
            <li>↑↓ 数字：相对远程超前 / 落后的提交数。</li>
          </ul>
          <h4>改动与提交</h4>
          <ul>
            <li>筛选：按路径、冲突、未跟踪过滤。</li>
            <li>暂存 / 全部暂存（Ctrl+S）：放入暂存区；取消：移出暂存区。</li>
            <li>放弃：丢弃工作区修改或删除未跟踪文件（需确认）。</li>
            <li>忽略：写入 .gitignore；历史：查看单文件提交记录。</li>
            <li>差异页「暂存此块 / 取消此块 / 放弃此块」：按改动块操作。</li>
            <li>提交（Ctrl+Enter）：用已暂存文件创建提交（需名字邮箱）。</li>
            <li>修改上次：改写最近未推送提交；撤销上次：去掉该提交，改动回暂存区。</li>
          </ul>
          <h4>分支</h4>
          <ul>
            <li>点击分支：切换；新建：创建并切过去；重命名；清理未跟踪文件。</li>
            <li>删除：删本地分支；未合并时会询问是否强制删除；当前分支可「设上游」。</li>
            <li>合并：把所选分支并入当前；变基：把当前接到所选分支之后（改写历史）。</li>
            <li>远程检出 / 删除：基于远程建本地分支，或删除远程分支。</li>
            <li>冲突时（合并/拣选/变基/还原）：编辑并暂存 →「继续」；或「放弃」中止。</li>
          </ul>
          <h4>历史 / 储藏 / 标签 / 终端</h4>
          <ul>
            <li>历史：搜索提交；拣选 / 还原 / 检出 / 重置；可比较两个引用。</li>
            <li>储藏：查看、应用、弹出或丢弃；可选含未跟踪文件。</li>
            <li>标签：创建（可填附注）、推送、推送全部、删本地、删远程。</li>
            <li>终端（默认页）：显示界面对应的 git 输出，也可手输命令。</li>
          </ul>
          <h4>设置（全屏）</h4>
          <ul>
            <li>账号登录 / 身份与远程 / 外观 / 行为 / 布局 / 语言 / 网络 / 重置 / 关于。</li>
            <li>外观：主题风格、配色、加载页/终端背景；行为：最近打开、提交图、缓存、同步方式、Release 仓库；布局：右侧页签。</li>
            <li>网络：GitHub 克隆镜像与 Hosts 片段；语言：中文 / English，可添加自定义语言代码。</li>
          </ul>
          <h4>多仓库与安全</h4>
          <ul>
            <li>顶部标签切换多个仓库；× 关闭标签（不删磁盘）。</li>
            <li>硬重置、强制推送、删远程分支/标签会有确认，请谨慎。</li>
            <li>操作过久时界面会自动恢复，可看终端或点刷新。</li>
          </ul>
          <p className="muted small">
            更完整的表格说明见安装目录中的《使用说明书.md》。
          </p>
        </div>
        <div className="modal-actions">
          <button type="button" className="primary" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
