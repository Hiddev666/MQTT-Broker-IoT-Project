#include "display.h"
#include "diagnostics.h"

static const uint32_t LOG_SCROLL_STEP_MS = 280;
static const uint32_t LOG_LINE_HOLD_MS = 900;
static Display* displayInstance_ = nullptr;

void Display::onDiagnosticLine(const char* line) {
  if (displayInstance_) displayInstance_->appendBootLog(line);
}

void Display::begin() {
  Wire.begin(SMARTBOX_PIN_I2C_SDA, SMARTBOX_PIN_I2C_SCL);
  lcd_.init();
  lcd_.backlight();
  lcd_.clear();
  ready_ = true;

  displayInstance_ = this;
  logMode_ = true;
  logStepMs_ = millis();
  Diagnostics::setLcdSink(&Display::onDiagnosticLine);
}

void Display::printLine(uint8_t row, const String& text) {
  if (!ready_) return;
  String padded = text;
  while (padded.length() < SMARTBOX_LCD_COLS) padded += ' ';
  if (padded.length() > SMARTBOX_LCD_COLS) padded = padded.substring(0, SMARTBOX_LCD_COLS);
  lcd_.setCursor(0, row);
  lcd_.print(padded);
}

void Display::appendBootLog(const char* line) {
  if (!line || line[0] == '\0') return;
  String s(line);
  if (s == lastEnqueued_) return; // collapse consecutive duplicates (e.g. NTP wait)
  // Avoid flooding the small LCD queue with repeated telemetry warnings while
  // preserving each distinct log line at least once during boot.
  size_t recent = (logCount_ < 8) ? logCount_ : 8;
  for (size_t i = 0; i < recent; i++) {
    size_t idx = (logTail_ + LOG_QUEUE_SIZE - 1 - i) % LOG_QUEUE_SIZE;
    if (strcmp(logQueue_[idx], line) == 0) return;
  }
  lastEnqueued_ = s;
  if (!logMode_) return;

  if (logCount_ >= LOG_QUEUE_SIZE) {
    // Drop oldest to keep most recent boot/MQTT lines.
    logHead_ = (logHead_ + 1) % LOG_QUEUE_SIZE;
    logCount_--;
  }
  strncpy(logQueue_[logTail_], line, LOG_LINE_MAX - 1);
  logQueue_[logTail_][LOG_LINE_MAX - 1] = '\0';
  logTail_ = (logTail_ + 1) % LOG_QUEUE_SIZE;
  logCount_++;
}

void Display::renderCurrentLog() {
  if (!ready_) return;
  const uint16_t frame = (uint16_t)(SMARTBOX_LCD_COLS * SMARTBOX_LCD_ROWS);
  const uint16_t maxOffset = (currentLog_.length() > frame) ? (uint16_t)(currentLog_.length() - frame) : 0;
  if (logOffset_ > maxOffset) logOffset_ = maxOffset;

  String row0 = currentLog_.substring(logOffset_, min<uint16_t>(logOffset_ + SMARTBOX_LCD_COLS, currentLog_.length()));
  uint16_t row1Start = logOffset_ + SMARTBOX_LCD_COLS;
  String row1 = (row1Start < currentLog_.length())
    ? currentLog_.substring(row1Start, min<uint16_t>(row1Start + SMARTBOX_LCD_COLS, currentLog_.length()))
    : String("");
  if (row0 != lastRow0_ || row1 != lastRow1_) {
    printLine(0, row0);
    printLine(1, row1);
    lastRow0_ = row0;
    lastRow1_ = row1;
  }
}

void Display::tickBootLog(uint32_t nowMs) {
  if (!logMode_ || !ready_) return;

  const uint16_t frame = (uint16_t)(SMARTBOX_LCD_COLS * SMARTBOX_LCD_ROWS);

  if (currentLog_.length() == 0) {
    if (logCount_ == 0) {
      if (logClosing_ && (nowMs - logCloseRequestedMs_ >= 400)) {
        logMode_ = false;
        renderDeferred();
      }
      return;
    }
    currentLog_ = String(logQueue_[logHead_]);
    logHead_ = (logHead_ + 1) % LOG_QUEUE_SIZE;
    logCount_--;
    logOffset_ = 0;
    logRendered_ = false;
    logStepMs_ = nowMs;
  }

  if (!logRendered_) {
    renderCurrentLog();
    logRendered_ = true;
    logStepMs_ = nowMs;
    return;
  }

  const uint16_t maxOffset = (currentLog_.length() > frame) ? (uint16_t)(currentLog_.length() - frame) : 0;
  if (maxOffset == 0) {
    if (nowMs - logStepMs_ >= LOG_LINE_HOLD_MS) {
      currentLog_ = "";
    }
    return;
  }

  if (nowMs - logStepMs_ >= LOG_SCROLL_STEP_MS) {
    logStepMs_ = nowMs;
    if (logOffset_ < maxOffset) {
      logOffset_++;
      renderCurrentLog();
    } else {
      currentLog_ = "";
    }
  }
}

void Display::finishBootLog() {
  if (!logMode_ || logClosing_) return;
  Diagnostics::setLcdMirror(false); // stop queueing new lines; drain the boot backlog first
  logClosing_ = true;
  logCloseRequestedMs_ = millis();
}

void Display::renderDeferred() {
  switch (deferredKind_) {
    case DeferredKind::STATE: {
      deferredKind_ = DeferredKind::NONE;
      showState(deferredState_, deferredLine2_.c_str());
      break;
    }
    case DeferredKind::MESSAGE: {
      deferredKind_ = DeferredKind::NONE;
      showMessage(deferredLine1_.c_str(), deferredLine2_.c_str());
      break;
    }
    case DeferredKind::OTP: {
      deferredKind_ = DeferredKind::NONE;
      showOtpPrompt(deferredOtpDigits_);
      break;
    }
    default: break;
  }
}

void Display::showBoot(const char* line2) {
  if (logMode_) {
    deferredKind_ = DeferredKind::MESSAGE;
    deferredLine1_ = "SmartBox Boot";
    deferredLine2_ = line2 ? line2 : "";
    return;
  }
  printLine(0, "SmartBox Boot");
  printLine(1, line2 ? line2 : "");
}

void Display::showMessage(const char* line1, const char* line2) {
  if (logMode_) {
    deferredKind_ = DeferredKind::MESSAGE;
    deferredLine1_ = line1 ? line1 : "";
    deferredLine2_ = line2 ? line2 : "";
    return;
  }
  printLine(0, line1 ? line1 : "");
  printLine(1, line2 ? line2 : "");
}

void Display::showOtpPrompt(uint8_t digitsEntered) {
  if (logMode_) {
    deferredKind_ = DeferredKind::OTP;
    deferredOtpDigits_ = digitsEntered;
    return;
  }
  String mask = "";
  for (uint8_t i = 0; i < SMARTBOX_OTP_LENGTH; i++) mask += (i < digitsEntered) ? '*' : '-';
  printLine(0, "Masukkan OTP");
  printLine(1, mask);
}

void Display::showState(DeviceState state, const char* line2) {
  if (logMode_) {
    deferredKind_ = DeferredKind::STATE;
    deferredState_ = state;
    deferredLine2_ = line2 ? line2 : "";
    return;
  }
  switch (state) {
    case DeviceState::IDLE_LOCKED: showMessage("Siap / Terkunci", line2 && line2[0] ? line2 : "Masukkan OTP"); break;
    case DeviceState::OFFLINE_LOCKED: showMessage("Offline", "Terkunci aman"); break;
    case DeviceState::OTP_INPUT: showOtpPrompt(0); break;
    case DeviceState::OTP_VERIFYING: showMessage("Verifikasi...", "Mohon tunggu"); break;
    case DeviceState::UNLOCKING: showMessage("Akses diterima", "Membuka..."); break;
    case DeviceState::WAITING_DOOR_OPEN: showMessage("Silakan buka", "pintu box"); break;
    case DeviceState::PACKAGE_LOADING: showMessage("Muat paket", "Tekan A selesai"); break;
    case DeviceState::FINISH_CHECK: showMessage("Cek berat...", "Jangan goyang"); break;
    case DeviceState::WAITING_DOOR_CLOSE: showMessage("Tutup pintu", "Lalu kunci"); break;
    case DeviceState::LOCKING: showMessage("Mengunci...", "Mohon tunggu"); break;
    case DeviceState::COMPLETED: showMessage("Selesai", "Terima kasih"); break;
    case DeviceState::RECOVERY_REQUIRED: showMessage("Recovery", "Sinkronisasi..."); break;
    case DeviceState::MAINTENANCE: showMessage("Maintenance", "Dashboard only"); break;
    case DeviceState::CONNECTING: showMessage("Menghubungkan", "WiFi/MQTT..."); break;
    case DeviceState::BOOT_SAFE: showBoot(line2); break;
    default: showMessage("SmartBox", deviceStateToStr(state)); break;
  }
}
