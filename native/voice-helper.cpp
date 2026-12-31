#include "sherpa-onnx/c-api/c-api.h"

#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <iostream>
#include <string>
#include <vector>

namespace {

std::string g_root;

std::string Join(const std::string &a, const std::string &b) {
#ifdef _WIN32
  return a + "\\" + b;
#else
  return a + "/" + b;
#endif
}

const SherpaOnnxOfflineRecognizer *g_recognizer = nullptr;
const SherpaOnnxOfflineTts *g_tts = nullptr;

std::string B64Decode(const std::string &in) {
  static const int8_t T[256] = {
      -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
      -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,62,-1,-1,-1,63,52,53,54,55,56,57,58,59,60,61,-1,-1,-1,-1,-1,-1,
      -1,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,-1,-1,-1,-1,-1,
      -1,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,-1,-1,-1,-1,-1};
  std::string out;
  int val = 0;
  int bits = -8;
  for (unsigned char c : in) {
    if (T[c] == -1) continue;
    val = (val << 6) + T[c];
    bits += 6;
    if (bits >= 0) {
      out.push_back(char((val >> bits) & 0xFF));
      bits -= 8;
    }
  }
  return out;
}

std::string B64Encode(const std::string &in) {
  static const char *A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string out;
  int val = 0;
  int bits = -6;
  for (unsigned char c : in) {
    val = (val << 8) + c;
    bits += 8;
    while (bits >= 0) {
      out.push_back(A[(val >> bits) & 0x3F]);
      bits -= 6;
    }
  }
  if (bits > -6) out.push_back(A[((val << 8) >> (bits + 8)) & 0x3F]);
  while (out.size() % 4) out.push_back('=');
  return out;
}

std::string JsonEscape(const std::string &in) {
  std::string out;
  for (unsigned char c : in) {
    if (c == '"' || c == '\\') {
      out.push_back('\\');
      out.push_back(char(c));
    } else if (c < 32) {
      char buf[8];
      std::snprintf(buf, sizeof(buf), "\\u%04x", c);
      out += buf;
    } else {
      out.push_back(char(c));
    }
  }
  return out;
}

bool LoadModels() {
  if (g_recognizer && g_tts) return true;
  if (!g_recognizer) {
    SherpaOnnxOfflineRecognizerConfig config;
    std::memset(&config, 0, sizeof(config));
    config.feat_config.sample_rate = 16000;
    config.feat_config.feature_dim = 80;
    std::string encoder = Join(g_root, "parakeet/encoder.int8.onnx");
    std::string decoder = Join(g_root, "parakeet/decoder.int8.onnx");
    std::string joiner = Join(g_root, "parakeet/joiner.int8.onnx");
    std::string tokens = Join(g_root, "parakeet/tokens.txt");
    std::string provider = "cpu:" + Join(g_root, "parakeet/ort.config");
    config.model_config.transducer.encoder = encoder.c_str();
    config.model_config.transducer.decoder = decoder.c_str();
    config.model_config.transducer.joiner = joiner.c_str();
    config.model_config.tokens = tokens.c_str();
    config.model_config.num_threads = 2;
    config.model_config.provider = provider.c_str();
    config.model_config.model_type = "nemo_transducer";
    config.decoding_method = "greedy_search";
    g_recognizer = SherpaOnnxCreateOfflineRecognizer(&config);
    if (!g_recognizer) return false;
  }
  if (!g_tts) {
    SherpaOnnxOfflineTtsConfig config;
    std::memset(&config, 0, sizeof(config));
    std::string kokoroDir = Join(g_root, "kokoro");
    std::string model = Join(kokoroDir, "model.onnx");
    std::string voices = Join(kokoroDir, "voices.bin");
    std::string tokens = Join(kokoroDir, "tokens.txt");
    std::string lexicon = Join(kokoroDir, "lexicon-gb-en.txt") + "," + Join(kokoroDir, "lexicon-us-en.txt");
    std::string fst = Join(g_root, "english_tn.fst");
    config.model.kokoro.model = model.c_str();
    config.model.kokoro.voices = voices.c_str();
    config.model.kokoro.tokens = tokens.c_str();
    config.model.kokoro.data_dir = "";
    config.model.kokoro.lexicon = lexicon.c_str();
    config.model.kokoro.length_scale = 1.0f;
    config.model.num_threads = 2;
    config.model.provider = "cpu";
    config.rule_fsts = fst.c_str();
    config.max_num_sentences = 1;
    g_tts = SherpaOnnxCreateOfflineTts(&config);
    if (!g_tts) return false;
  }
  return true;
}

std::string Transcribe(const std::string &pcm) {
  if (pcm.size() < 2) return "";
  const auto *samples16 = reinterpret_cast<const int16_t *>(pcm.data());
  int32_t n = int32_t(pcm.size() / 2);
  std::vector<float> samples(static_cast<size_t>(n));
  for (int32_t i = 0; i < n; ++i) samples[static_cast<size_t>(i)] = samples16[i] / 32768.0f;
  const SherpaOnnxOfflineStream *stream = SherpaOnnxCreateOfflineStream(g_recognizer);
  SherpaOnnxAcceptWaveformOffline(stream, 16000, samples.data(), n);
  SherpaOnnxDecodeOfflineStream(g_recognizer, stream);
  const SherpaOnnxOfflineRecognizerResult *result = SherpaOnnxGetOfflineStreamResult(stream);
  std::string text = result && result->text ? result->text : "";
  SherpaOnnxDestroyOfflineRecognizerResult(result);
  SherpaOnnxDestroyOfflineStream(stream);
  return text;
}

std::string Speak(const std::string &text, int32_t speaker_id, float speed) {
  const SherpaOnnxGeneratedAudio *audio = SherpaOnnxOfflineTtsGenerate(g_tts, text.c_str(), speaker_id, speed);
  if (!audio) return "";
  std::string wav;
  wav.resize(44 + size_t(audio->n) * 2);
  auto *out = reinterpret_cast<unsigned char *>(&wav[0]);
  auto write32 = [&](int offset, uint32_t value) {
    out[offset] = value & 255;
    out[offset + 1] = (value >> 8) & 255;
    out[offset + 2] = (value >> 16) & 255;
    out[offset + 3] = (value >> 24) & 255;
  };
  auto write16 = [&](int offset, uint16_t value) {
    out[offset] = value & 255;
    out[offset + 1] = (value >> 8) & 255;
  };
  std::memcpy(out, "RIFF", 4);
  write32(4, 36 + uint32_t(audio->n) * 2);
  std::memcpy(out + 8, "WAVE", 4);
  std::memcpy(out + 12, "fmt ", 4);
  write32(16, 16);
  write16(20, 1);
  write16(22, 1);
  write32(24, uint32_t(audio->sample_rate));
  write32(28, uint32_t(audio->sample_rate) * 2);
  write16(32, 2);
  write16(34, 16);
  std::memcpy(out + 36, "data", 4);
  write32(40, uint32_t(audio->n) * 2);
  for (int32_t i = 0; i < audio->n; ++i) {
    float sample = audio->samples[i];
    if (sample > 1) sample = 1;
    if (sample < -1) sample = -1;
    int16_t value = int16_t(sample * 32767);
    out[44 + i * 2] = value & 255;
    out[45 + i * 2] = (value >> 8) & 255;
  }
  SherpaOnnxDestroyOfflineTtsGeneratedAudio(audio);
  return wav;
}

}  // namespace

int main(int argc, char **argv) {
  if (argc < 2) {
    std::cerr << "voice root required\n";
    return 2;
  }
  g_root = argv[1];
  setvbuf(stdout, nullptr, _IONBF, 0);
  std::string line;
  while (std::getline(std::cin, line)) {
    if (!line.empty() && line.back() == '\r') line.pop_back();
    if (line == "QUIT") break;
    if (line == "LOAD") {
      if (!LoadModels()) {
        std::cout << "{\"ok\":false,\"error\":\"load\"}" << std::endl;
      } else {
        std::cout << "{\"ok\":true}" << std::endl;
      }
      continue;
    }
    if (line.rfind("T ", 0) == 0) {
      if (!LoadModels()) {
        std::cout << "{\"ok\":false,\"error\":\"load\"}" << std::endl;
        continue;
      }
      std::string text = Transcribe(B64Decode(line.substr(2)));
      std::cout << "{\"ok\":true,\"text\":\"" << JsonEscape(text) << "\"}" << std::endl;
      continue;
    }
    if (line.rfind("S ", 0) == 0) {
      if (!LoadModels()) {
        std::cout << "{\"ok\":false,\"error\":\"load\"}" << std::endl;
        continue;
      }
      std::string rest = line.substr(2);
      int32_t speaker_id = 21;
      float speed = 1.0f;
      std::string payload = rest;
      size_t first = rest.find(' ');
      if (first != std::string::npos) {
        size_t second = rest.find(' ', first + 1);
        if (second != std::string::npos) {
          std::string speakerText = rest.substr(0, first);
          std::string speedText = rest.substr(first + 1, second - first - 1);
          char *speakerEnd = nullptr;
          char *speedEnd = nullptr;
          long parsedSpeaker = std::strtol(speakerText.c_str(), &speakerEnd, 10);
          float parsedSpeed = std::strtof(speedText.c_str(), &speedEnd);
          if (!speakerText.empty() && speakerEnd && *speakerEnd == '\0' && !speedText.empty() &&
              speedEnd && *speedEnd == '\0') {
            speaker_id = static_cast<int32_t>(parsedSpeaker);
            speed = parsedSpeed;
            payload = rest.substr(second + 1);
          }
        }
      }
      if (speaker_id < 0) speaker_id = 0;
      if (speaker_id > 53) speaker_id = 53;
      if (!(speed == speed)) speed = 1.0f;
      if (speed < 0.5f) speed = 0.5f;
      if (speed > 2.0f) speed = 2.0f;
      std::string wav = Speak(B64Decode(payload), speaker_id, speed);
      if (wav.empty()) std::cout << "{\"ok\":false,\"error\":\"speak\"}" << std::endl;
      else std::cout << "{\"ok\":true,\"wav\":\"" << B64Encode(wav) << "\"}" << std::endl;
      continue;
    }
    std::cout << "{\"ok\":false,\"error\":\"unknown\"}" << std::endl;
  }
  if (g_tts) SherpaOnnxDestroyOfflineTts(g_tts);
  if (g_recognizer) SherpaOnnxDestroyOfflineRecognizer(g_recognizer);
  return 0;
}
