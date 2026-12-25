-- Align default calibration factor with the validated HX711_ADC bench configuration (100.085).
ALTER TABLE "Device" ALTER COLUMN "calibrationFactor" SET DEFAULT 100.085;
