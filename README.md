# woctezuma.github.io

This repository contains JavaScript code to visualize as a graph the similarity between Steam games.

## Visualization

-   [Top 100 in 2 weeks](?dataset=top100in2weeks)
-   [Top 1000 owned](?dataset=top1000owned)

Both datasets are available from the [main page](.), where you can switch between them, search for games, and reset the zoom.

The viewer (`index.html`, `css/style.css`, `js/main.js`) uses D3 v7. To add a dataset, drop a `data/<name>.json` file (`nodes` + `links` with numeric node indices) and add an `<option>` to the dataset selector in `index.html`.

CI (`.github/workflows/validate.yml`) syntax-checks the JavaScript and validates every `data/*.json` file.

## References

-   [Visualization template](https://github.com/aesuli/word2vec_exploration/tree/master/visualization_template),
-   [`steam-descriptions`](https://github.com/woctezuma/steam-descriptions): retrieve games with similar store descriptions,
-   [`download-steam-banners`](https://github.com/woctezuma/download-steam-banners): retrieve games with similar store banners,
-   [`download-steam-screenshots`](https://github.com/woctezuma/download-steam-screenshots): retrieve games with similar store screenshots.
