-- 小鹤双拼小工具：<leader>zh 查键位表

return {
	'AQchance/flash-zh-simple.nvim',
	event = 'VeryLazy',
	dependencies = { 'folke/flash.nvim', 'rainzm/flash-zh.nvim' },
	config = function()
		-- 插件默认的 <leader>xs / <leader>xh 和 init.vim 里的 <leader>x（terminal）前缀撞车，换成 z 前缀
		for _, lhs in ipairs({ '<leader>xs', '<leader>xh' }) do
			pcall(vim.keymap.del, 'n', lhs)
		end
		vim.keymap.set('n', '<leader>zh', '<cmd>XiaoheHelp<cr>', { desc = '小鹤双拼键位表' })
	end,
}
