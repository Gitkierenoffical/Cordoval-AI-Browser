# Live smoke test

This check is off by default. It needs a real OpenRouter key supplied by an environment variable. The key is not printed.

```
CORDOVAL_LIVE_SMOKE=1 OPENROUTER_API_KEY=your-key npm run smoke:live
```

The automated tests use a mock OpenRouter server and do not need a key.
