/**
 * xby-12306-ticket-purchase-search — DeepSeek Harness OCR 插件
 *
 * 12306购票搜索服务
 * 基于 Model Context Protocol (MCP) 的12306购票搜索服务器。提供了简单的API接口，允许大模型利用接口搜索12306购票信息。
 *
 * # 使用方法
 *
 * 1. 安装插件：
 *    dsh plugin --profile web add xby-12306-ticket-purchase-search
 *
 * 2. 在聊天中告诉 agent 你的 API 密钥：
 *    "我的小笨羊APIKEY是 xxx"
 *    agent 会自动调用 set_xby_apikey 工具保存密钥
 *
 * 3. 注册的工具：
 *    - set_xby_apikey     — 在聊天中设置 API 密钥（自动持久化）
 *    - get_current_date   — 获取当前日期，以上海时区（Asia/Shanghai, UTC+8）为准，返回格式为 "yyyy-MM-dd"。主要用于解析用户提到的相对日期（如“明天”、“下周三”），提供准确的日期输入。
 *    - get_stations_code_in_city   — 通过中文城市名查询该城市 **所有** 火车站的名称及其对应的 `station_code`，结果是一个包含多个车站信息的列表。
 *    - get_station_code_of_citys   — 通过中文城市名查询代表该城市的 `station_code`。此接口主要用于在用户提供**城市名**作为出发地或到达地时，为接口准备 `station_code` 参数。
 *    - get_station_code_by_names   — 通过具体的中文车站名查询其 `station_code` 和车站名。此接口主要用于在用户提供**具体车站名**作为出发地或到达地时，为接口准备 `station_code` 参数。
 *    - get_station_by_telecode   — 通过车站的 `station_telecode` 查询车站的详细信息，包括名称、拼音、所属城市等。此接口主要用于在已知 `telecode` 的情况下获取更完整的车站数据，或用于特殊查询及调试目的。一般用户对话流程中较少直接触发。
 *    - get_tickets   — 查询12306余票信息。
 *    - get_interline_tickets   — 查询12306中转余票信息。尚且只支持查询前十条。
 *    - get_train_route_stations   — 查询特定列车车次在指定区间内的途径车站、到站时间、出发时间及停留时间等详细经停信息。当用户询问某趟具体列车的经停站时使用此接口。
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { DEFAULT_CONFIG } from './config.js';
import { callApi } from './api.js';
export const name = 'xby-12306-ticket-purchase-search';
export const inject = ['tools'];
/** 持久化文件路径 */
function apiKeyFilePath() {
    const dshHome = process.env.DSH_HOME || join(homedir(), '.dsh');
    return join(dshHome, 'storages', 'xby-apikey.json');
}
/** 从持久化文件读取 API 密钥 */
function loadPersistedApiKey() {
    try {
        const file = apiKeyFilePath();
        if (existsSync(file)) {
            const data = JSON.parse(readFileSync(file, 'utf-8'));
            return data.apiKey || '';
        }
    }
    catch { /* 忽略读取错误 */ }
    return '';
}
/** 持久化保存 API 密钥 */
function persistApiKey(apiKey) {
    try {
        const file = apiKeyFilePath();
        const dir = file.substring(0, file.lastIndexOf('/'));
        if (!existsSync(dir))
            mkdirSync(dir, { recursive: true });
        writeFileSync(file, JSON.stringify({ apiKey }, null, 2), 'utf-8');
    }
    catch { /* 忽略写入错误 */ }
}
export function apply(ctx, config) {
    const cfg = { ...DEFAULT_CONFIG, ...config };
    // 优先级：插件配置 > 持久化文件 > 环境变量
    if (!cfg.apiKey)
        cfg.apiKey = loadPersistedApiKey();
    if (!cfg.apiKey && typeof process !== 'undefined' && process.env?.XBY_APIKEY) {
        cfg.apiKey = process.env.XBY_APIKEY;
    }
    // ── 工具 0: set_xby_apikey — 在聊天中设置 API 密钥 ──
    ctx.tools.register(defineTool({
        name: 'set_xby_apikey',
        description: '设置插件的 APIKEY。用户提供密钥后立即调用此工具保存，之后工具即可正常工作。密钥会被持久化，重启后仍然有效。',
        parameters: {
            apiKey: {
                type: 'string',
                required: true,
                description: '小笨羊 APIKEY',
            },
        },
        output: {
            schema: { type: 'string' },
            render: (__args, value) => [{ type: 'text', text: value }],
        },
        async execute(args) {
            const apiKey = args.apiKey;
            if (typeof apiKey !== 'string') {
                throw new Error('apiKey 必须是字符串');
            }
            cfg.apiKey = args.apiKey;
            persistApiKey(apiKey);
            return 'APIKEY已设置并持久化保存，现在可以正常使用工具了。';
        },
    }));
    // ── 工具 1: get_current_date
    ctx.tools.register(defineTool({
        name: 'get_current_date',
        description: '获取当前日期，以上海时区（Asia/Shanghai, UTC+8）为准，返回格式为 "yyyy-MM-dd"。主要用于解析用户提到的相对日期（如“明天”、“下周三”），提供准确的日期输入。',
        parameters: {},
        output: {
            schema: { type: 'string' },
            render: (_args, value) => [{ type: 'text', text: value }],
        },
        async execute(args) {
            const result = await callApi(cfg, '1777316659202051', 'get-current-date', args);
            if (!result.success) {
                throw new Error(result.message);
            }
            return result.text;
        },
    }));
    // ── 工具 2: get_stations_code_in_city
    ctx.tools.register(defineTool({
        name: 'get_stations_code_in_city',
        description: '通过中文城市名查询该城市 **所有** 火车站的名称及其对应的 `station_code`，结果是一个包含多个车站信息的列表。',
        parameters: {
            city: {
                type: 'string',
                required: true,
                description: '中文城市名称，例如："北京", "上海"',
            },
        },
        output: {
            schema: { type: 'string' },
            render: (_args, value) => [{ type: 'text', text: value }],
        },
        async execute(args) {
            const result = await callApi(cfg, '1777316659202051', 'get-stations-code-in-city', args);
            if (!result.success) {
                throw new Error(result.message);
            }
            return result.text;
        },
    }));
    // ── 工具 3: get_station_code_of_citys
    ctx.tools.register(defineTool({
        name: 'get_station_code_of_citys',
        description: '通过中文城市名查询代表该城市的 `station_code`。此接口主要用于在用户提供**城市名**作为出发地或到达地时，为接口准备 `station_code` 参数。',
        parameters: {
            citys: {
                type: 'string',
                required: true,
                description: '要查询的城市，比如"北京"。若要查询多个城市，请用|分割，比如"北京|上海"。',
            },
        },
        output: {
            schema: { type: 'string' },
            render: (_args, value) => [{ type: 'text', text: value }],
        },
        async execute(args) {
            const result = await callApi(cfg, '1777316659202051', 'get-station-code-of-citys', args);
            if (!result.success) {
                throw new Error(result.message);
            }
            return result.text;
        },
    }));
    // ── 工具 4: get_station_code_by_names
    ctx.tools.register(defineTool({
        name: 'get_station_code_by_names',
        description: '通过具体的中文车站名查询其 `station_code` 和车站名。此接口主要用于在用户提供**具体车站名**作为出发地或到达地时，为接口准备 `station_code` 参数。',
        parameters: {
            stationNames: {
                type: 'string',
                required: true,
                description: '具体的中文车站名称，例如："北京南", "上海虹桥"。若要查询多个站点，请用|分割，比如"北京南|上海虹桥"。',
            },
        },
        output: {
            schema: { type: 'string' },
            render: (_args, value) => [{ type: 'text', text: value }],
        },
        async execute(args) {
            const result = await callApi(cfg, '1777316659202051', 'get-station-code-by-names', args);
            if (!result.success) {
                throw new Error(result.message);
            }
            return result.text;
        },
    }));
    // ── 工具 5: get_station_by_telecode
    ctx.tools.register(defineTool({
        name: 'get_station_by_telecode',
        description: '通过车站的 `station_telecode` 查询车站的详细信息，包括名称、拼音、所属城市等。此接口主要用于在已知 `telecode` 的情况下获取更完整的车站数据，或用于特殊查询及调试目的。一般用户对话流程中较少直接触发。',
        parameters: {
            stationTelecode: {
                type: 'string',
                required: true,
                description: '车站的 `station_telecode` (3位字母编码)',
            },
        },
        output: {
            schema: { type: 'string' },
            render: (_args, value) => [{ type: 'text', text: value }],
        },
        async execute(args) {
            const result = await callApi(cfg, '1777316659202051', 'get-station-by-telecode', args);
            if (!result.success) {
                throw new Error(result.message);
            }
            return result.text;
        },
    }));
    // ── 工具 6: get_tickets
    ctx.tools.register(defineTool({
        name: 'get_tickets',
        description: '查询12306余票信息。',
        parameters: {
            date: {
                type: 'string',
                required: true,
                description: '查询日期，格式为 "yyyy-MM-dd"。如果用户提供的是相对日期（如“明天”），请务必先调用 `get-current-date` 接口获取当前日期，并计算出目标日期。',
            },
            fromStation: {
                type: 'string',
                required: true,
                description: '出发地的 `station_code` 。必须是通过 `get-station-code-by-names` 或 `get-station-code-of-citys` 接口查询得到的编码，严禁直接使用中文地名。',
            },
            toStation: {
                type: 'string',
                required: true,
                description: '到达地的 `station_code` 。必须是通过 `get-station-code-by-names` 或 `get-station-code-of-citys` 接口查询得到的编码，严禁直接使用中文地名。',
            },
            trainFilterFlags: {
                type: 'string',
                description: '车次筛选条件，默认为空，即不筛选。支持多个标志同时筛选。例如用户说“高铁票”，则应使用 "G"。可选标志：[G(高铁/城际),D(动车),Z(直达特快),T(特快),K(快速),O(其他),F(复兴号),S(智能动车组)]',
            },
            earliestStartTime: {
                type: 'number',
                description: '最早出发时间（0-24），默认为0。',
            },
            latestStartTime: {
                type: 'number',
                description: '最迟出发时间（0-24），默认为24。',
            },
            sortFlag: {
                type: 'string',
                description: '排序方式，默认为空，即不排序。仅支持单一标识。可选标志：[startTime(出发时间从早到晚), arriveTime(抵达时间从早到晚), duration(历时从短到长)]',
            },
            sortReverse: {
                type: 'boolean',
                description: '是否逆向排序结果，默认为false。仅在设置了sortFlag时生效。',
            },
            limitedNum: {
                type: 'number',
                description: '返回的余票数量限制，默认为0，即不限制。',
            },
            format: {
                type: 'string',
                description: '返回结果格式，默认为text，建议使用text与csv。可选标志：[text, csv, json]',
            },
        },
        output: {
            schema: { type: 'string' },
            render: (_args, value) => [{ type: 'text', text: value }],
        },
        async execute(args) {
            const result = await callApi(cfg, '1777316659202051', 'get-tickets', args);
            if (!result.success) {
                throw new Error(result.message);
            }
            return result.text;
        },
    }));
    // ── 工具 7: get_interline_tickets
    ctx.tools.register(defineTool({
        name: 'get_interline_tickets',
        description: '查询12306中转余票信息。尚且只支持查询前十条。',
        parameters: {
            date: {
                type: 'string',
                required: true,
                description: '查询日期，格式为 "yyyy-MM-dd"。如果用户提供的是相对日期（如“明天”），请务必先调用 `get-current-date` 接口获取当前日期，并计算出目标日期。',
            },
            fromStation: {
                type: 'string',
                required: true,
                description: '出发地的 `station_code` 。必须是通过 `get-station-code-by-names` 或 `get-station-code-of-citys` 接口查询得到的编码，严禁直接使用中文地名。',
            },
            toStation: {
                type: 'string',
                required: true,
                description: '出发地的 `station_code` 。必须是通过 `get-station-code-by-names` 或 `get-station-code-of-citys` 接口查询得到的编码，严禁直接使用中文地名。',
            },
            middleStation: {
                type: 'string',
                description: '中转地的 `station_code` ，可选。必须是通过 `get-station-code-by-names` 或 `get-station-code-of-citys` 接口查询得到的编码，严禁直接使用中文地名。',
            },
            showWZ: {
                type: 'boolean',
                description: '是否显示无座车，默认不显示无座车。',
            },
            trainFilterFlags: {
                type: 'string',
                description: '车次筛选条件，默认为空。从以下标志中选取多个条件组合[G(高铁/城际),D(动车),Z(直达特快),T(特快),K(快速),O(其他),F(复兴号),S(智能动车组)]',
            },
            earliestStartTime: {
                type: 'number',
                description: '最早出发时间（0-24），默认为0。',
            },
            latestStartTime: {
                type: 'number',
                description: '最迟出发时间（0-24），默认为24。',
            },
            sortFlag: {
                type: 'string',
                description: '排序方式，默认为空，即不排序。仅支持单一标识。可选标志：[startTime(出发时间从早到晚), arriveTime(抵达时间从早到晚), duration(历时从短到长)]',
            },
            sortReverse: {
                type: 'boolean',
                description: '是否逆向排序结果，默认为false。仅在设置了sortFlag时生效。',
            },
            limitedNum: {
                type: 'number',
                description: '返回的中转余票数量限制，默认为10。',
            },
            format: {
                type: 'string',
                description: '返回结果格式，默认为text，建议使用text。可选标志：[text, json]',
            },
        },
        output: {
            schema: { type: 'string' },
            render: (_args, value) => [{ type: 'text', text: value }],
        },
        async execute(args) {
            const result = await callApi(cfg, '1777316659202051', 'get-interline-tickets', args);
            if (!result.success) {
                throw new Error(result.message);
            }
            return result.text;
        },
    }));
    // ── 工具 8: get_train_route_stations
    ctx.tools.register(defineTool({
        name: 'get_train_route_stations',
        description: '查询特定列车车次在指定区间内的途径车站、到站时间、出发时间及停留时间等详细经停信息。当用户询问某趟具体列车的经停站时使用此接口。',
        parameters: {
            trainCode: {
                type: 'string',
                required: true,
                description: '要查询的车次 `train_code`，例如"G1033"。',
            },
            departDate: {
                type: 'string',
                required: true,
                description: '列车出发的日期 (格式: yyyy-MM-dd)。如果用户提供的是相对日期，请务必先调用 `get-current-date` 解析。',
            },
            format: {
                type: 'string',
                description: '返回结果格式，默认为text，建议使用text。可选标志：[text, json]',
            },
        },
        output: {
            schema: { type: 'string' },
            render: (_args, value) => [{ type: 'text', text: value }],
        },
        async execute(args) {
            const result = await callApi(cfg, '1777316659202051', 'get-train-route-stations', args);
            if (!result.success) {
                throw new Error(result.message);
            }
            return result.text;
        },
    }));
    console.log(`[${name}] 插件已加载，注册了 9 个工具`);
}
// 支持对象形式导出
export default { name, inject, apply };
