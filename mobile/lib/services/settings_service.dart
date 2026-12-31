import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../models/app_settings.dart';
import '../models/enums.dart';

/// Manages persistent app preferences and secure storage for the Gemini API key.
///
/// The API key is stored only in [FlutterSecureStorage]. If platform secure
/// storage is unavailable, saving fails closed rather than writing the key to
/// ordinary [SharedPreferences]. Legacy plaintext fallback values are removed.
class SettingsService {
  SettingsService({
    FlutterSecureStorage? secureStorage,
    this._preferences,
  }) : _secureStorage =
           secureStorage ??
           const FlutterSecureStorage(
             aOptions: AndroidOptions(resetOnError: true),
             iOptions: IOSOptions(
               accessibility: KeychainAccessibility.first_unlock,
             ),
           );

  static const String _apiKeySecureKey = 'rased_gemini_api_key';
  static const String _apiKeyFallbackKey = 'rased_gemini_api_key_fallback';
  static const String _apiKeyVerificationVersionKey =
      'rased_gemini_api_key_verification_version';
  static const int _apiKeyVerificationVersion = 1;
  static const String _transcriptionModeKey = 'rased_transcription_mode';
  static const String _showOriginalKey = 'rased_show_original_by_default';
  static const String _darkModeKey = 'rased_dark_mode';
  static const String _translateToArabicKey = 'rased_translate_to_arabic';
  static const String _customVocabularyKey = 'rased_custom_vocabulary';

  final FlutterSecureStorage _secureStorage;
  SharedPreferences? _preferences;

  Future<SharedPreferences> _getPrefs() async {
    return _preferences ??= await SharedPreferences.getInstance();
  }

  /// Loads all saved [AppSettings] from local storage.
  Future<AppSettings> loadSettings() async {
    final prefs = await _getPrefs();
    final apiKey = await _readApiKey(prefs);

    return AppSettings(
      apiKey: apiKey,
      transcriptionMode: TranscriptionMode.fromValue(
        prefs.getString(_transcriptionModeKey),
      ),
      showOriginalByDefault: prefs.getBool(_showOriginalKey) ?? true,
      darkMode: prefs.getBool(_darkModeKey) ?? false,
      translateToArabic: prefs.getBool(_translateToArabicKey) ?? true,
      customVocabulary: prefs.getStringList(_customVocabularyKey) ?? const [],
    );
  }

  /// Saves all [AppSettings], keeping the API key in secure storage.
  Future<void> saveSettings(AppSettings settings) async {
    final prefs = await _getPrefs();
    await prefs.setString(
      _transcriptionModeKey,
      settings.transcriptionMode.apiValue,
    );
    await prefs.setBool(_showOriginalKey, settings.showOriginalByDefault);
    await prefs.setBool(_darkModeKey, settings.darkMode);
    await prefs.setBool(_translateToArabicKey, settings.translateToArabic);
    await prefs.setStringList(
      _customVocabularyKey,
      settings.customVocabulary
          .map((item) => item.trim())
          .where((item) => item.isNotEmpty)
          .toList(),
    );

    if (settings.apiKey.trim().isEmpty) {
      await clearApiKey();
    } else {
      await saveApiKey(settings.apiKey);
    }
  }

  /// Saves the Gemini API key only in the platform secure storage.
  /// Never downgrades to plain-text preferences when the keystore fails.
  Future<void> saveApiKey(String apiKey) async {
    final trimmed = apiKey.trim();
    final prefs = await _getPrefs();

    if (trimmed.isEmpty) {
      await clearApiKey();
      return;
    }

    try {
      await _secureStorage.write(key: _apiKeySecureKey, value: trimmed);
      await prefs.remove(_apiKeyFallbackKey);
      // This version is written only after the settings UI has verified the key.
      await prefs.setInt(
        _apiKeyVerificationVersionKey,
        _apiKeyVerificationVersion,
      );
    } catch (_) {
      await prefs.remove(_apiKeyFallbackKey);
      throw StateError(
        'تعذّر حفظ مفتاح Gemini داخل التخزين الآمن لهذا الجهاز. '
        'لم يُحفظ المفتاح في SharedPreferences كبديل غير مشفّر.',
      );
    }
  }

  /// Removes the secure key and any legacy plain-text fallback value.
  Future<void> clearApiKey() async {
    final prefs = await _getPrefs();
    Object? secureError;
    try {
      await _secureStorage.delete(key: _apiKeySecureKey);
    } catch (error) {
      secureError = error;
    }
    await prefs.remove(_apiKeyFallbackKey);
    if (secureError != null) {
      throw StateError('تعذّر تأكيد حذف مفتاح Gemini من التخزين الآمن.');
    }
  }

  Future<String> _readApiKey(SharedPreferences prefs) async {
    // Remove legacy plain-text keys from previous app versions.
    await prefs.remove(_apiKeyFallbackKey);

    final verificationVersion =
        prefs.getInt(_apiKeyVerificationVersionKey) ?? 0;
    if (verificationVersion < _apiKeyVerificationVersion) {
      // Older app versions allowed a separate Save action without proving the
      // key worked. Never trust those keys after this migration.
      try {
        await _secureStorage.delete(key: _apiKeySecureKey);
        await prefs.setInt(
          _apiKeyVerificationVersionKey,
          _apiKeyVerificationVersion,
        );
      } catch (_) {
        // Fail closed: don't return a possibly unverified legacy key.
        return '';
      }
      return '';
    }

    try {
      return (await _secureStorage.read(key: _apiKeySecureKey) ?? '').trim();
    } catch (_) {
      // Fail closed: do not recover the key from unencrypted preferences.
      return '';
    }
  }
}
