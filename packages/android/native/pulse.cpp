#include <jni.h>
#include <llama.h>
#include <ggml-backend.h>
#include <algorithm>
#include <chrono>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <string>
#include <vector>

namespace {
constexpr int contextSize = 2048;
constexpr int maxReply = 192;
constexpr int chunk = 128;
std::mutex inference;
std::once_flag backend;

std::string bytes(JNIEnv *env, jbyteArray input) {
    if (!input) throw std::runtime_error("Invalid model input");
    const auto size = env->GetArrayLength(input);
    if (size > 24576) throw std::runtime_error("Input too long");
    std::string result(size, '\0');
    env->GetByteArrayRegion(input, 0, size, reinterpret_cast<jbyte *>(result.data()));
    if (result.find('\0') != std::string::npos) throw std::runtime_error("Invalid model input");
    return result;
}

template<typename T, void (*release)(T *)>
std::unique_ptr<T, decltype(release)> checked(T *ptr) {
    if (!ptr) throw std::runtime_error("Could not load the local model. Check available memory.");
    return {ptr, release};
}

std::string reply(const std::string &cpu, const std::string &path, const std::string &prompt) {
    std::lock_guard<std::mutex> lock(inference);
    std::call_once(backend, [&] {
        llama_log_set([](ggml_log_level, const char *, void *) {}, nullptr);
        if (!ggml_backend_load(cpu.c_str())) throw std::runtime_error("CPU backend unavailable");
        llama_backend_init();
    });
    using Clock = std::chrono::steady_clock;
    const auto deadline = Clock::now() + std::chrono::seconds(100);
    auto params = llama_model_default_params();
    params.n_gpu_layers = 0;
    params.load_mode = LLAMA_LOAD_MODE_MMAP;
    auto model = checked<llama_model, llama_model_free>(llama_model_load_from_file(path.c_str(), params));
    const auto *vocab = llama_model_get_vocab(model.get());
    std::vector<llama_token> tokens(contextSize - maxReply);
    const int count = llama_tokenize(vocab, prompt.data(), static_cast<int>(prompt.size()),
        tokens.data(), static_cast<int>(tokens.size()), true, true);
    if (count < 1 || count > static_cast<int>(tokens.size())) {
        throw std::runtime_error("Context full. Shorten the question or clear the chat.");
    }
    auto options = llama_context_default_params();
    options.n_ctx = contextSize;
    options.n_batch = options.n_ubatch = chunk;
    options.n_threads = options.n_threads_batch = 2;
    auto context = checked<llama_context, llama_free>(llama_init_from_model(model.get(), options));
    auto batch = checked<llama_batch_ext, llama_batch_ext_free>(llama_batch_ext_init(context.get()));
    auto sampler = checked<llama_sampler, llama_sampler_free>(llama_sampler_init_greedy());
    int offset = 0;
    auto decode = [&](const llama_token *input, int n, bool output) {
        if (Clock::now() > deadline) throw std::runtime_error("Local model timed out");
        llama_batch_ext_clear(batch.get());
        for (int i = 0; i < n; ++i) {
            const int index = llama_batch_ext_add_token(batch.get(), 0, input[i]);
            const llama_pos pos = offset++;
            if (index < 0 || !llama_batch_ext_set_pos(batch.get(), index, &pos))
                throw std::runtime_error("Invalid model input");
        }
        if (output) llama_batch_ext_set_output_logits(batch.get(), n - 1, true);
        if (llama_process(context.get(), LLAMA_PROCESS_TYPE_DECODE, batch.get()) != 0)
            throw std::runtime_error("Local inference failed");
    };
    while (offset < count) {
        const int n = std::min(chunk, count - offset);
        decode(tokens.data() + offset, n, offset + n == count);
    }
    std::string answer;
    for (int i = 0; i < maxReply; ++i) {
        const auto token = llama_sampler_sample(sampler.get(), context.get(), -1);
        if (llama_vocab_is_eog(vocab, token)) return answer;
        char buf[1024];
        const int n = llama_token_to_piece(vocab, token, buf, sizeof(buf), 0, false);
        if (n < 0) throw std::runtime_error("Invalid output token");
        answer.append(buf, n);
        decode(&token, 1, true);
    }
    throw std::runtime_error("Answer too long. Ask for a shorter reply.");
}
} // namespace

extern "C" JNIEXPORT jbyteArray JNICALL
Java_com_aipulse_mobile_LocalModel_complete(JNIEnv *env, jclass, jbyteArray cpu, jbyteArray model, jbyteArray prompt) {
    try {
        const auto output = reply(bytes(env,cpu), bytes(env,model), bytes(env,prompt));
        auto size = static_cast<jsize>(output.size());
        auto result = env->NewByteArray(size);
        if (result) env->SetByteArrayRegion(result, 0, size, reinterpret_cast<const jbyte *>(output.data()));
        return result;
    } catch (const std::exception &error) {
        env->ThrowNew(env->FindClass("java/lang/IllegalStateException"), error.what());
    } catch (...) {
        env->ThrowNew(env->FindClass("java/lang/IllegalStateException"), "Local inference failed");
    }
    return nullptr;
}
