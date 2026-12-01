// 语音转文字：Windows 自带的语音识别（Windows.Media.SpeechRecognition，连续听写）。
// 识别中的半句（partial）和说完的一句（final）都回调出去；声音不保存、不上传到我们这边任何地方
// （Windows 的“联机语音识别”是系统自己的服务，需要用户在系统设置里打开）。
use std::sync::Mutex;
use windows::core::{Ref, HSTRING};
use windows::Foundation::TypedEventHandler;
use windows::Globalization::Language;
use windows::Media::SpeechRecognition::{
    SpeechContinuousRecognitionCompletedEventArgs, SpeechContinuousRecognitionResultGeneratedEventArgs, SpeechContinuousRecognitionSession,
    SpeechRecognitionHypothesisGeneratedEventArgs, SpeechRecognitionResultStatus, SpeechRecognitionScenario, SpeechRecognitionTopicConstraint,
    SpeechRecognizer,
};

struct Rec(SpeechRecognizer);
unsafe impl Send for Rec {}
static CUR: Mutex<Option<Rec>> = Mutex::new(None);

fn explain(code: i32, fallback: String) -> String {
    match code as u32 {
        0x8004_5509 => "要先在 Windows 设置 → 隐私和安全性 → 语音 里打开「联机语音识别」".into(),
        0x8007_0005 => "没有麦克风权限：在 Windows 设置 → 隐私和安全性 → 麦克风 里允许桌面应用使用麦克风".into(),
        0x8004_5505 | 0x8004_5508 => "没有找到这个语言的语音包：在 Windows 设置 → 时间和语言 → 语音 里添加".into(),
        _ => fallback,
    }
}

/// 开始听写。lang 如 "zh-CN" / "en-US"；on_text(文字, 是否说完了)；on_end(出错信息，正常结束为空)
pub fn start(lang: &str, on_text: impl Fn(String, bool) + Send + Sync + Clone + 'static, on_end: impl Fn(String) + Send + Sync + 'static) -> Result<(), String> {
    stop();
    unsafe {
        let _ = windows::Win32::System::WinRT::RoInitialize(windows::Win32::System::WinRT::RO_INIT_MULTITHREADED);
    }
    let err = |e: windows::core::Error| explain(e.code().0, format!("语音识别启动失败：{}", e.message()));
    let rec = Language::CreateLanguage(&HSTRING::from(lang)).and_then(|l| SpeechRecognizer::Create(&l)).or_else(|_| SpeechRecognizer::new()).map_err(err)?;
    let dict = SpeechRecognitionTopicConstraint::Create(SpeechRecognitionScenario::Dictation, &HSTRING::from("dictation")).map_err(err)?;
    rec.Constraints().and_then(|c| c.Append(&dict)).map_err(err)?;
    let compiled = rec.CompileConstraintsAsync().and_then(|op| op.get()).map_err(err)?;
    let st = compiled.Status().map_err(err)?;
    if st != SpeechRecognitionResultStatus::Success {
        return Err(if st == SpeechRecognitionResultStatus::NetworkFailure {
            "联网的语音识别连不上，检查一下网络".into()
        } else {
            "语音识别用不了：要在 Windows 设置 → 隐私和安全性 → 语音 里打开「联机语音识别」，并安装对应语言的语音包".into()
        });
    }
    let t1 = on_text.clone();
    rec.HypothesisGenerated(&TypedEventHandler::new(move |_: Ref<SpeechRecognizer>, a: Ref<SpeechRecognitionHypothesisGeneratedEventArgs>| {
        if let Ok(a) = a.ok() {
            if let Ok(t) = a.Hypothesis().and_then(|h| h.Text()) {
                t1(t.to_string(), false);
            }
        }
        Ok(())
    }))
    .map_err(err)?;
    let sess = rec.ContinuousRecognitionSession().map_err(err)?;
    let t2 = on_text;
    sess.ResultGenerated(&TypedEventHandler::new(move |_: Ref<SpeechContinuousRecognitionSession>, a: Ref<SpeechContinuousRecognitionResultGeneratedEventArgs>| {
        if let Ok(a) = a.ok() {
            if let Ok(t) = a.Result().and_then(|r| r.Text()) {
                if !t.is_empty() {
                    t2(t.to_string(), true);
                }
            }
        }
        Ok(())
    }))
    .map_err(err)?;
    sess.Completed(&TypedEventHandler::new(move |_: Ref<SpeechContinuousRecognitionSession>, a: Ref<SpeechContinuousRecognitionCompletedEventArgs>| {
        let st = a.ok().and_then(|a| a.Status()).unwrap_or(SpeechRecognitionResultStatus::Success);
        let msg = match st {
            SpeechRecognitionResultStatus::Success | SpeechRecognitionResultStatus::UserCanceled | SpeechRecognitionResultStatus::TimeoutExceeded => String::new(),
            SpeechRecognitionResultStatus::MicrophoneUnavailable => "找不到麦克风".into(),
            SpeechRecognitionResultStatus::NetworkFailure => "联网的语音识别断开了".into(),
            _ => "语音识别中断了".into(),
        };
        *CUR.lock().unwrap_or_else(|e| e.into_inner()) = None;
        on_end(msg);
        Ok(())
    }))
    .map_err(err)?;
    sess.StartAsync().and_then(|op| op.get()).map_err(err)?;
    *CUR.lock().unwrap_or_else(|e| e.into_inner()) = Some(Rec(rec));
    Ok(())
}

pub fn stop() {
    let cur = CUR.lock().unwrap_or_else(|e| e.into_inner()).take();
    if let Some(Rec(r)) = cur {
        if let Ok(s) = r.ContinuousRecognitionSession() {
            let _ = s.StopAsync().and_then(|op| op.get());
        }
        let _ = r.Close();
    }
}
