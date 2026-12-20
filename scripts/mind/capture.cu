// Build in a private copy of Paradox Engine v0.8.2. Reuse the runner's
// runtime and prefill path, with one extra readback per greedy decode.
#define main paradox_cli_main
#include "paradox-runner.inc"
#undef main
#include <cmath>
#include <iomanip>

int main(int argc, char **argv) try {
    using namespace pdx::runtime;
    require(argc == 6, "capture MODEL PROFILE INPUT.i32 EOS_ID END_OF_TEXT_ID");
    Runtime r(argv[1], argv[2]);
    require(!r.is_moe_qsa && !r.is_muse_dflash && r.config.temperature == 0 &&
            !r.config.penalties(), "expected a dense greedy model");
    if (r.use_replay) r.initialize_dispatch(false);
    const int vocab = r.S.vocab_size, limit = 256;
    const auto input = read_i32_tokens(argv[3], vocab);
    const int pos = int(input.size()) - 1;
    const int eos = std::stoi(argv[4]), end = std::stoi(argv[5]);
    require(pos >= 0 && pos + limit + 9 < r.RING, "invalid prompt length");

    // Keep logits in RAM only. No disk writes or entropy calculations in the timed loop.
    std::vector<float> rows(size_t(limit) * vocab);
    std::vector<int> ids(limit), mapping(vocab);
    std::vector<double> ms(limit);
    CU(pdx::backend::memcpy_d2h_async(mapping.data(), r.omap, vocab * sizeof(int), r.stream));
    CU(pdx::backend::stream_sync(r.stream));
    r.reset();
    const auto start = Clock::now();
    fill(r, input, pos, false);
    r.fp32_state_pos = -1;
    r.upload(r.ids(), input.data() + pos, 1);
    int n = 0;
    for (; n < limit; ++n) {
        r.step(0, false, pos + limit + 9);
        std::remove_pointer_t<decltype(r.vote())> vote{};
        CU(pdx::backend::memcpy_d2h_async(&vote, r.vote(), sizeof(vote), r.stream));
        CU(pdx::backend::memcpy_d2h_async(rows.data() + size_t(n) * vocab, r.logit_buffer(),
                                          vocab * sizeof(float), r.stream));
        CU(pdx::backend::stream_sync(r.stream));
        ms[n] = std::chrono::duration<double, std::milli>(Clock::now() - start).count();
        require(vote.count == 1, "expected exactly one token per step");
        ids[n] = vote.ids[0];
        if (ids[n] == eos || ids[n] == end) break;
    }
    require(n > 0 && n < limit, "expected a complete answer within 256 tokens");
    if (r.use_replay) r.finish_dispatch();

    // Shannon entropy of the full next-token distribution at unit temperature.
    // The engine stores output rows in physical order. Check every greedy choice.
    std::cout << std::fixed << std::setprecision(6);
    for (int i = 0; i < n; ++i) {
        const auto row = rows.data() + size_t(i) * vocab;
        const auto peak = std::max_element(row, row + vocab);
        require(mapping[peak - row] == ids[i], "logit/token mismatch");
        double sum = 0, weighted = 0;
        for (int j = 0; j < vocab; ++j) {
            const double delta = double(row[j]) - *peak;
            if (delta == -INFINITY) continue;
            const double w = std::exp(delta);
            sum += w;
            weighted += w * delta;
        }
        const double bits = (std::log(sum) - weighted / sum) / std::log(2.0);
        require(std::isfinite(bits) && bits >= 0, "non-finite entropy");
        std::cout << "MIND " << ids[i] << " " << ms[i] << " " << bits << "\n";
    }
    return 0;
} catch (const std::exception &e) {
    std::cerr << e.what() << "\n";
    return 1;
}
