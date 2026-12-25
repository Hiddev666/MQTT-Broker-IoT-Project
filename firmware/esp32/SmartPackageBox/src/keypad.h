#pragma once
#include <Arduino.h>
#include "app_state.h"
#include "config.h"

class KeypadInput {
 public:
  void begin();
  void tick(uint32_t nowMs);
  bool hasSubmit() const { return submitReady_; }
  String takeSubmit();
  bool finishPressed() const { return finishPressed_; }
  bool consumeFinish();
  void clearBuffer();
  size_t length() const { return bufferLen_; }
  bool isIdleExpired(uint32_t nowMs) const;

 private:
  char scanKey();
  void pushDigit(char c, uint32_t nowMs);

  char buffer_[SMARTBOX_OTP_LENGTH + 1] = {0};
  size_t bufferLen_ = 0;
  bool submitReady_ = false;
  bool finishPressed_ = false;
  uint32_t lastInputMs_ = 0;
  char candidate_ = 0;
  uint32_t candidateSinceMs_ = 0;
  char debouncedKey_ = 0;
};
