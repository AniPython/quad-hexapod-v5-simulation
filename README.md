# 六足机器人浏览器仿真

使用 Vite + 原生 JavaScript + Three.js，支持六个一键姿态、全部 12 个舵机独立控制和一键恢复姿态，构成基础六足机器人 3D 姿态编辑器。未使用 React 或 Rapier。

## 运行

```bash
npm install
npm run dev
```

打开终端显示的本地地址。

## 模型加载

模型位于 `public/models/hexapod.glb`，页面会通过 `/models/hexapod.glb` 自动加载。当前文件复制自项目根目录的 `models/hexapod.glb`；后续替换模型时，请更新 `public/models/hexapod.glb`。

保留模型原始比例，添加关节层级时保持零件世界姿态，再通过外层分组平移，使初始模型在 XZ 平面居中、底部位于 Y=0。加载后自动计算世界坐标包围盒，根据模型尺寸和窗口宽高比调整相机观察距离、裁剪范围和控制器目标。

浏览器开发者工具的控制台会输出所有模型节点的 `name`、`type`、`parentName`，以及包围盒和尺寸。未命名节点的名称保留为空字符串。加载失败时输出错误提示，并保留基础场景。

## 关节定义（阶段 3）

`src/joints.js` 保存关节配置；模型加载后 `bindRobotJoints(model)` 返回以逻辑名称为键的 `Map`。每项包含配置 `definition`、模型引用 `object`、导入姿态 `restPose`、校准状态 `calibration` 和装配关系 `assembly`。浏览器控制台会输出完整对应表。

以下映射根据零件几何位置推定，暂约定模型加载后 **-Z 为前、-X 为左、+Y 为上**，尚待实物确认。L/R 表示左/右，F/M/B 表示前/中/后，U/D 表示上/下。

| 腿位置 | 上关节 → 模型节点 | 下关节 → 模型节点 |
| --- | --- | --- |
| 左前 | LFU → SG9000 | LFD → SG9001 |
| 左中 | LMU → SG9002 | LMD → SG9003 |
| 左后 | LBU → SG9004 | LBD → SG9005 |
| 右前 | RFU → SG9006 | RFD → SG9007 |
| 右中 | RMU → SG9008 | RMD → SG9009 |
| 右后 | RBU → SG9010 | RBD → SG9011 |

GLB 原始名称中的 `SG90.00` 经 GLTFLoader 处理后为 `SG9000`，配置使用后者。数组顺序不代表硬件接线通道；目前 `hardwareChannel` 为 `null`。

每条配置都有 `name`、`node`、`axis`、`direction`、`offset`、`min`、`max`、`home`。`joints.js` 保留原始零件绑定，运行时以 `robotConfig.js` 的控制配置为准。角度统一用度；`offset=0`、`min=0`、`max=180`、`home=90` 是初始配置，不能视为实物已验证的机械范围或中位。

`axis` 是关节枢轴的局部控制轴：上关节为 `z`，下关节为 `x`。`pivotAxis` 是从模型几何推导的实际输出轴方向，位于原始 `STEP_Root` 坐标系；创建枢轴时把局部 `axis` 对齐到 `pivotAxis`，因此六个下关节可拥有不同的空间轴向。实物校准标记仍为 `false`。

控制阶段的角度约定为：`模型相对转角（度）= direction × (舵机角度 - home) + offset`，`offset` 表示模型侧角度补偿；换算为弧度后相对保存的初始姿态应用，不能逐帧累加。全部 12 个关节均可在浏览器内控制，不发送硬件指令。

**原始 GLB 的限制：** 12 个 SG90 都是 `STEP_Root` 下的同级 Mesh，局部原点相同；没有关节枢轴，也没有上下肢父子运动链。`jointDefinitions.node` 表示舵机零件身份，原始绑定的 `readyForMotion=false` 表示外壳网格不能直接驱动。控制器使用运行时建立的独立枢轴，不把外壳绑定视为已校准。

### 已确认的实物装配关系

身体固定 6 个上关节舵机的外壳；6 个下肢各固定一个下关节舵机的外壳。上肢 A/B 是镜像连接件，各有 3 个，两端分别连接同一条腿上、下舵机的输出轴。

| 关节 | 外壳固定到 | 输出轴连接到 | 相对父级运动的零件 |
| --- | --- | --- | --- |
| U（上关节） | 身体 | 上肢 A 或 B | 上肢、下舵机外壳、下肢 |
| D（下关节） | 下肢 | 上肢 A 或 B | 下舵机外壳、下肢 |

六条腿均在内存中建立以下运动层级，原始 GLB 文件不变：

```text
身体
├─ 上舵机外壳（相对身体固定）
└─ U 枢轴（位于上舵机输出轴）
   ├─ 上肢 A/B 连接件
   └─ D 枢轴（位于下舵机输出轴）
      ├─ 下舵机外壳
      └─ 下肢
```

`legAssemblies` 记录 6 条腿的连接件和下肢节点。`assembly` 中的 `casingAttachedTo`、`shaftAttachedTo`、`movingParts` 都是实际模型节点引用；`parentJoint` 表示逻辑上级关节。零件缺失或重名会报错。上下关节通过父子层级传递运动，不会对同一零件重复施加上关节变换。

下关节采用外壳随下肢运动的安装方式。当前 `pivotAxis` 均由舵机外壳指向输出端，采用上关节 `direction=1`、下关节 `direction=-1`，表达“外壳相对输出轴”与“输出轴相对外壳”的相反转角。这不是按 A/B 镜像简单翻转；连接真实硬件前仍需逐个校准实际舵机的正方向。

装配原理已确认，具体节点与前后左右的对应仍是几何推定。12 根轴的位置和方向已从当前 GLB 几何中估算；与实物对应前还需确认前/左、接线编号，并校准正反转、零位和机械限位。

执行 `npm test` 可使用实际 GLB 检查唯一绑定、原始姿态保持及缺失/重名节点报错。

## 12 舵机姿态编辑（阶段 5）

页面右侧按左前、右前、左中、右中、左后、右后分组，每组提供“上 / 下”两个滑块，范围 0～180°，默认 90°，实时显示角度。面板可独立滚动，顶部“全部恢复 90°”按钮同时恢复全部关节、滑块和数值显示。模型加载和初始化成功前禁用控件，失败时显示提示。

- `src/robotConfig.js`：定义 12 个关节的角度参数、模型轴心、轴向和父关节。例如 `servoNode=SG9000` 是上舵机网格，`node=LFU_Pivot` 是受控枢轴。
- `src/servoController.js`：`createRobotPivots(model, bindings)` 建立全部枢轴；`createServoController(model)` 返回统一的 `setServoAngle(name, angle)`、`getServoAngles()` 和 `resetAllAngles()`。输入、返回值和角度快照均为 degree；超限输入会限幅，非法数值或未知舵机名称会报错。
- `src/servoPanel.js`：生成分组滑块，调用控制层并显示结果，不包含弧度转换或 Three.js 旋转代码。

当前配置全部 90° 对应原始装配姿态。每次从基准四元数计算，避免累计误差。上关节转动时，上肢、下枢轴、下舵机和下肢整体随动；下关节独立控制只改变下舵机和下肢相对上肢的姿态。上舵机外壳与身体固定，其他腿不会被该关节带动。

轴心以 SG9000 顶部同心圆截面为基准，通过对应三角形的刚体配准推导其余舵机。测试核对全部 12 个输出端截面的圆心与法向；替换 GLB 后需重新核对 `pivotPosition` 和 `pivotAxis`。完整 0～180° 是编辑范围，不包含碰撞、地面接触或机械限位仿真。

执行 `npm test` 验证所有关节的初始姿态、运动零件范围、角度端点、上下关节组合、方向补偿、重复调用、全部重置及错误输入。受限环境无法启动测试子进程时可执行 `npm test -- --test-isolation=none`。

## 操作

### 一键姿态（阶段 6）

右侧优先显示「站立」「趴下」「抬左前腿」「抬右前腿」「身体降低」「身体升高」六个按钮，点击后同步更新模型、12 个滑块和角度数值。当前选中的姿态会高亮；手动调整任一滑块后显示“自定义姿态”。「微调关节角度」默认收起，展开后仍可使用全部滑块。

`src/poses.js` 中的每个姿态都是完整的 12 舵机角度对象，全部使用 degree。`controller.applyPose(angles)` 先校验完整性和范围，再统一调用 `setServoAngle`，不会继承前一个姿态的残余角度；非法姿态在改动模型前整体拒绝。UI 不包含角度转换或姿态角度数据。

站立使用略屈腿的姿态，为身体升高留出空间；它与“全部恢复 90°”不同。当前模型全部 90° 已接近腿部伸直。抬前腿以站立为基准，仅修改指定前腿的下关节，其他关节保持站立角度。

`src/modelPlacement.js` 在角度改变后按模型最低点调整外层分组的 Y 位置，以呈现身体升降和贴地的静态预览。这是几何显示对齐，不模拟重力、支撑稳定性、碰撞或所有脚同时接地；未加入 Rapier。相机和模型比例保持不变。姿态角度适用于当前模型展示，实际硬件仍需校准。

### 观察与微调

- 鼠标左键拖动：旋转视角。
- 鼠标滚轮：缩放。
- 鼠标右键拖动：平移。
- 触摸屏：单指旋转，双指缩放和平移。

场景包含透视相机、轨道控制器、网格、坐标轴、环境光和方向光，并随窗口尺寸自动调整。

## 项目结构

```text
index.html       页面入口
src/main.js      Three.js 场景与交互（中文注释）
src/joints.js    12 个关节定义、校准状态与模型节点绑定
src/robotConfig.js  12 舵机控制参数和枢轴位置、方向
src/servoController.js  枢轴构建与 setServoAngle 角度控制
src/servoPanel.js  滑块交互与角度显示
src/poses.js      六个完整的 12 舵机姿态
src/modelPlacement.js  静态预览的地面对齐
src/style.css    全屏画布与浅灰色背景
tests/joints.test.js  真实模型绑定验证
tests/servoController.test.js  12 关节运动、组合和重置验证
tests/poses.test.js  姿态完整性、升降、抬腿和复位验证
package.json     依赖与运行命令
public/models/   放置 hexapod.glb 模型文件
```

执行 `npm run build` 生成 `dist/`，执行 `npm run preview` 预览构建结果。

参考：[Vite 文档](https://vite.dev/guide/)、[OrbitControls 文档](https://threejs.org/docs/pages/OrbitControls.html)。
