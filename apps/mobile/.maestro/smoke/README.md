# Smoke flows

A fast pass over the kit (src/kit) on the Release simulator build with the screenshot demo data
("Kopiyka Shots", never your own simulators). Every step leaves a screenshot in the output folder,
so one run is both a test and a visual review.

```sh
bash scripts/screenshots/run.sh --build --lang en          # once per code change (~5 min)
bash scripts/screenshots/run.sh --install --seed --lang en # fresh demo data
bash .maestro/smoke/run.sh                                 # ~1 min
```
