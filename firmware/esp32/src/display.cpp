#include "display.h"

void Display::begin() {
  Wire.begin(SMARTBOX_PIN_I2C_SDA, SMARTBOX_PIN_I2C_SCL);
  lcd_.init();
  lcd_.backlight();
  ready_ = true;
  showBoot();
}

void Display::printLine(uint8_t row, const String& text) {
  if (!ready_) return;
  String padded = text;
  while (padded.length() < SMARTBOX_LCD_COLS) padded += ' ';
  if (padded.length() > SMARTBOX_LCD_COLS) padded = padded.substring(0, SMARTBOX_LCD_COLS);
  lcd_.setCursor(0, row);
  lcd_.print(padded);
}

void Display::showBoot(const char* line2) {
  printLine(0, "SmartBox Boot");
  printLine(1, line2);
}

void Display::showMessage(const char* line1, const char* line2) {
  printLine(0, line1);
  printLine(1, line2);
}

void Display::showOtpPrompt(uint8_t digitsEntered) {
  String mask = "";
  for (uint8_t i = 0; i < SMARTBOX_OTP_LENGTH; i++) mask += (i < digitsEntered) ? '*' : '-';
  printLine(0, "Masukkan OTP");
  printLine(1, mask);
}

void Display::showState(DeviceState state, const char* line2) {
  switch (state) {
    case DeviceState::IDLE_LOCKED: showMessage("Siap / Terkunci", line2[0] ? line2 : "Masukkan OTP"); break;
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
