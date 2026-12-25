#include "display.h"

void Display::begin() {
  Wire.begin(SMARTBOX_PIN_I2C_SDA, SMARTBOX_PIN_I2C_SCL);
  lcd_.init();
  lcd_.backlight();
  lcd_.clear();
  ready_ = true;
  bootStageActive_ = true;
  currentStage_ = BootStage::BOOT;
  printLine(0, "SmartBox Boot");
  printLine(1, "Boot safe / OK");
}

void Display::printLine(uint8_t row, const String& text) {
  if (!ready_) return;
  String padded = text;
  while (padded.length() < SMARTBOX_LCD_COLS) padded += ' ';
  if (padded.length() > SMARTBOX_LCD_COLS) padded = padded.substring(0, SMARTBOX_LCD_COLS);
  lcd_.setCursor(0, row);
  lcd_.print(padded);
}

void Display::showBootStage(BootStage stage) {
  if (!bootStageActive_ || !ready_ || stage == currentStage_) return;
  currentStage_ = stage;
  switch (stage) {
    case BootStage::BOOT:           printLine(0, "SmartBox Boot");   printLine(1, "Boot safe / OK"); break;
    case BootStage::WIFI_CONNECTING: printLine(0, "WiFi");           printLine(1, "Menghubungkan..."); break;
    case BootStage::NTP_SYNC:       printLine(0, "WiFi OK");         printLine(1, "Sinkron jam NTP"); break;
    case BootStage::WSS_CONNECTING: printLine(0, "WSS");             printLine(1, "Menghubungkan..."); break;
    case BootStage::WSS_HANDSHAKE:  printLine(0, "WSS");             printLine(1, "TLS + WS upgrade"); break;
    case BootStage::MQTT_CONNECTED: printLine(0, "MQTT");            printLine(1, "Terhubung"); break;
    default: break;
  }
}

void Display::finishBootStage() {
  if (!bootStageActive_) return;
  bootStageActive_ = false;
  renderDeferred();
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
  if (bootStageActive_) {
    deferredKind_ = DeferredKind::MESSAGE;
    deferredLine1_ = "SmartBox Boot";
    deferredLine2_ = line2 ? line2 : "";
    return;
  }
  printLine(0, "SmartBox Boot");
  printLine(1, line2 ? line2 : "");
}

void Display::showMessage(const char* line1, const char* line2) {
  if (bootStageActive_) {
    deferredKind_ = DeferredKind::MESSAGE;
    deferredLine1_ = line1 ? line1 : "";
    deferredLine2_ = line2 ? line2 : "";
    return;
  }
  printLine(0, line1 ? line1 : "");
  printLine(1, line2 ? line2 : "");
}

void Display::showOtpPrompt(uint8_t digitsEntered) {
  if (bootStageActive_) {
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
  if (bootStageActive_) {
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
