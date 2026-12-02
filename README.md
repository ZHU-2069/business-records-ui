# 业务记录展示界面 (Business Records UI)

从 SaaS 系统读取业务记录并展示的 Web 界面。当前为项目初始化骨架，接口层留有替换位置。

## 计划结构

```
business-records-ui/
├── index.html        # 入口页面（业务记录列表展示）
├── css/              # 样式
├── js/               # 逻辑：数据加载、渲染、筛选
└── api.md            # SaaS 数据接口约定（待补充）
```

## 数据来源

业务记录来自 SaaS 系统 API。接入时需提供：

- 接口地址（URL）
- 鉴权方式（Token / Cookie / 签名）
- 字段清单或一份样例数据

未接入真实 API 前，页面使用内置演示数据渲染。
