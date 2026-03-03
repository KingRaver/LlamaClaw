package ai.llamaclaw.android.ui

import androidx.compose.runtime.Composable
import ai.llamaclaw.android.MainViewModel
import ai.llamaclaw.android.ui.chat.ChatSheetContent

@Composable
fun ChatSheet(viewModel: MainViewModel) {
  ChatSheetContent(viewModel = viewModel)
}
