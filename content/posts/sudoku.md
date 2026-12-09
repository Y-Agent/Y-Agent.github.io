---
title: "Can a One-Layer Transformer Solve Hard Sudoku?"
date: 2026-12-09
lastmod: 2026-12-09
author: "Heejune Sheen, Siyu Chen, Jianliang He, Awni Altabaa, and Zhuoran Yang"
description: "How a one-layer Transformer learns from easy Sudoku puzzles, guides longer searches with an environment, and makes interpretable choices."
cover: "/images/sudoku/cover.png"
categories:
  - "Research Blog"
tags:
  - "Transformers"
  - "Mechanistic Interpretability"
  - "Reasoning"
draft: false
math: false
toc: false
readingTime: 13
---

<script>
  window.location.replace("/sudoku/" + window.location.search + window.location.hash);
</script>

<noscript>
  <meta http-equiv="refresh" content="0;url=/sudoku/">
  <p><a href="/sudoku/">Read the Sudoku blog and explore the interactive demo.</a></p>
</noscript>

<strong style="font-size: 0.85em; letter-spacing: 1px; color: #3B9DD9;">AUTHORS:</strong>
<small>Heejune Sheen, Siyu Chen, Jianliang He, Awni Altabaa, and Zhuoran Yang</small>

<strong style="font-size: 0.85em; letter-spacing: 1px; color: #3B9DD9;">AFFILIATIONS:</strong>
<small>Yale University</small>

We study how a one-layer, one-head Transformer learns from easy Sudoku puzzles and guides longer searches through interaction with an environment. The article explains the learned cell-selection, digit-selection, and backtracking mechanisms, with an interactive demo of recorded model trajectories.

<a href="/sudoku/#watch-the-search-unfold">Explore the embedded demo.</a>
