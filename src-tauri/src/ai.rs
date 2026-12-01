// AI 拆解（可选，默认关闭）：把一段话 / 群通知拆成多条任务。同 Electron 版 ai.js。
//   ollama  本机 Ollama（http://127.0.0.1:11434），离线、免费，推荐 qwen2.5:3b
//   在线 API：位置预留，暂未接入（见 via_api）
use serde_json::{json, Value};

pub const OLLAMA_DEFAULT: &str = "qwen2.5:3b";
const OLLAMA_URL: &str = "http://127.0.0.1:11434/api/chat";

fn schema() -> Value {
    json!({
      "type": "object", "additionalProperties": false, "required": ["tasks"],
      "properties": { "tasks": { "type": "array", "items": {
        "type": "object", "additionalProperties": false,
        "required": ["title", "due", "priority", "repeat", "note"],
        "properties": {
          "title": { "type": "string", "description": "简短的任务标题，动词开头，不含时间" },
          "due": { "type": "string", "description": "截止时间，本地时间 'YYYY-MM-DDTHH:mm'；没有明确时间就是空串" },
          "priority": { "type": "integer", "enum": [1, 2, 3], "description": "3 = 紧急/重要，2 = 普通，1 = 不急" },
          "repeat": { "type": "string", "enum": ["", "day", "weekday", "week", "month", "days:2", "days:3", "days:7", "days:14", "days:30"] },
          "note": { "type": "string", "description": "补充说明（地点、要带的东西、链接等），没有就空串" }
        } } } }
    })
}
fn system_prompt() -> String {
    [
        "你是一个帮用户记待办事项的秘书。把用户给的一段文字（可能是自己随手写的话，也可能是复制来的群通知、老师消息、邮件）整理成待办任务列表。",
        "规则：",
        "- 只提取用户需要去做的事；纯通知性的内容（例如“已收到”“谢谢大家”）不要变成任务。",
        "- 一件事有多个步骤且时间不同时，拆成多条；同一时间做的几件小事可以合成一条。",
        "- 截止时间根据“现在”推算具体日期；只说了日期没说时间，用 18:00；完全没有时间就留空。",
        "- “之前/前”指截止时间；“每天/每周X/工作日/每月X号/每N天”对应 repeat。",
        "- 标题要短（不超过 20 个字），保留原文里的课程名、文件名等关键信息；其余细节放进 note。",
    ]
    .join("\n")
}
fn user_prompt(text: &str) -> String {
    use chrono::Datelike;
    let now = chrono::Local::now();
    let wd = ["日", "一", "二", "三", "四", "五", "六"][now.weekday().num_days_from_sunday() as usize];
    format!("现在是 {}（星期{}）。\n\n请整理下面这段文字：\n<text>\n{}\n</text>", now.format("%Y-%m-%d %H:%M"), wd, text)
}
fn normalize(obj: &Value) -> Value {
    let list = obj.get("tasks").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    let due_ok = |s: &str| chrono::NaiveDateTime::parse_from_str(s, "%Y-%m-%dT%H:%M").is_ok() && s.len() == 16;
    Value::Array(
        list.iter()
            .map(|t| {
                let title: String = crate::data::s_of(t.get("title")).trim().chars().take(120).collect();
                let due = t.get("due").and_then(|v| v.as_str()).filter(|s| due_ok(s));
                let p = t.get("priority").and_then(|v| v.as_i64()).filter(|p| (1..=3).contains(p)).unwrap_or(2);
                let rep = t.get("repeat").and_then(|v| v.as_str()).filter(|r| !r.is_empty() && t.get("due").and_then(|d| d.as_str()).map(|d| !d.is_empty()).unwrap_or(false));
                let note: String = crate::data::s_of(t.get("note")).trim().chars().take(1000).collect();
                json!({ "title": title, "due": due, "priority": p, "repeat": rep, "note": note })
            })
            .filter(|t| !t["title"].as_str().unwrap_or("").is_empty())
            .take(20)
            .collect(),
    )
}

// 在线 API：预留位置，暂未接入。接入时用 system_prompt() / user_prompt() 组请求，按 schema() 输出 JSON，返回 normalize(结果)
#[allow(dead_code)]
fn via_api(_text: &str) -> Result<Value, String> {
    Err("在线 API 暂未接入".into())
}

fn via_ollama(text: &str, model: &str) -> Result<Value, String> {
    let model = if model.is_empty() { OLLAMA_DEFAULT } else { model };
    let body = json!({
      "model": model, "stream": false, "format": schema(), "options": { "temperature": 0 },
      "messages": [ { "role": "system", "content": system_prompt() }, { "role": "user", "content": user_prompt(text) } ]
    });
    let res = ureq::post(OLLAMA_URL).timeout(std::time::Duration::from_secs(60)).send_json(body);
    let res = match res {
        Ok(r) => r,
        Err(ureq::Error::Status(code, r)) => {
            let b = r.into_string().unwrap_or_default();
            let hint = if b.to_lowercase().contains("not found") { format!("：没有模型 {model}，先执行 ollama pull {model}") } else { String::new() };
            return Err(format!("Ollama 返回 {code}{hint}"));
        }
        Err(_) => return Err(format!("连不上本机 Ollama（127.0.0.1:11434）。请先安装并运行 Ollama，再执行 ollama pull {model}")),
    };
    let data: Value = res.into_json().map_err(|e| e.to_string())?;
    let content = data.get("message").and_then(|m| m.get("content")).and_then(|c| c.as_str()).unwrap_or("{}");
    let parsed: Value = serde_json::from_str(content).map_err(|e| e.to_string())?;
    Ok(normalize(&parsed))
}

/// parse(text, provider, model) → [{ title, due, priority, repeat, note }]
pub fn parse(text: &str, provider: &str, model: &str) -> Result<Value, String> {
    let t: String = text.trim().chars().take(6000).collect();
    if t.is_empty() {
        return Ok(json!([]));
    }
    if provider == "ollama" {
        return via_ollama(&t, model);
    }
    Err("还没有在设置里开启 AI 拆解".into())
}

/// 聊天：messages = [{role, content}]（system 提示由页面按秘书人设拼好），返回回复文字
pub fn chat(messages: &Value, provider: &str, model: &str) -> Result<String, String> {
    if provider != "ollama" {
        return Err("还没有在设置里开启 AI".into());
    }
    let model = if model.is_empty() { OLLAMA_DEFAULT } else { model };
    let body = json!({ "model": model, "stream": false, "options": { "temperature": 0.7 }, "messages": messages });
    let res = match ureq::post(OLLAMA_URL).timeout(std::time::Duration::from_secs(90)).send_json(body) {
        Ok(r) => r,
        Err(ureq::Error::Status(code, r)) => {
            let b = r.into_string().unwrap_or_default();
            let hint = if b.to_lowercase().contains("not found") { format!("：没有模型 {model}，先执行 ollama pull {model}") } else { String::new() };
            return Err(format!("Ollama 返回 {code}{hint}"));
        }
        Err(_) => return Err("连不上本机 Ollama（127.0.0.1:11434），先打开 Ollama 吧".into()),
    };
    let data: Value = res.into_json().map_err(|e| e.to_string())?;
    let text = data.get("message").and_then(|m| m.get("content")).and_then(|c| c.as_str()).unwrap_or("").trim().to_string();
    // 有的模型会输出 <think>…</think>，去掉
    let text = match (text.find("<think>"), text.find("</think>")) {
        (Some(a), Some(b)) if b > a => format!("{}{}", &text[..a], &text[b + 8..]).trim().to_string(),
        _ => text,
    };
    Ok(text)
}
