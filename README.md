# 六足机器人浏览器仿真

使用 Vite + 原生 JavaScript + Three.js，包含基础场景和六足机器人 GLB 模型加载，不包含舵机控制、React 或 Rapier。

## 运行

```bash
npm install
npm run dev
```

打开终端显示的本地地址。

## 模型加载

模型位于 `public/models/hexapod.glb`，页面会通过 `/models/hexapod.glb` 自动加载。当前文件复制自项目根目录的 `models/hexapod.glb`；后续替换模型时，请更新 `public/models/hexapod.glb`。

保留模型原始比例和内部节点变换，仅通过外层分组平移，使模型在 XZ 平面居中、底部位于 Y=0。加载后自动计算世界坐标包围盒，根据模型尺寸和窗口宽高比调整相机观察距离、裁剪范围和控制器目标。

浏览器开发者工具的控制台会输出所有模型节点的 `name`、`type`、`parentName`，以及包围盒和尺寸。未命名节点的名称保留为空字符串。加载失败时输出错误提示，并保留基础场景。

## 操作

- 鼠标左键拖动：旋转视角。
- 鼠标滚轮：缩放。
- 鼠标右键拖动：平移。
- 触摸屏：单指旋转，双指缩放和平移。

场景包含透视相机、轨道控制器、网格、坐标轴、环境光和方向光，并随窗口尺寸自动调整。

## 项目结构

```text
index.html       页面入口
src/main.js      Three.js 场景与交互（中文注释）
src/style.css    全屏画布与浅灰色背景
package.json     依赖与运行命令
public/models/   放置 hexapod.glb 模型文件
```

执行 `npm run build` 生成 `dist/`，执行 `npm run preview` 预览构建结果。

参考：[Vite 文档](https://vite.dev/guide/)、[OrbitControls 文档](https://threejs.org/docs/pages/OrbitControls.html)。
